import type http from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { WebSocketServer, type WebSocket } from 'ws';
import type { OnlineClientWsMessage, OnlineServerWsMessage } from '../../types/online.ts';
import {
  type OnlineAuthUser,
  OnlineMatchManager,
  sharedOnlineMatchManager,
} from './onlineMatchManager.ts';
import { detectForbiddenMatchFields, sanitizeRoomCode } from './validation.ts';

interface AuthedOnlineRequest extends Request {
  onlineUser?: OnlineAuthUser;
}

function getSupabaseEnv(): { url: string; anonKey: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!url || !anonKey) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  } catch {
    return null;
  }
  return { url, anonKey };
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 6 ? token : null;
}

/**
 * Autentica um token Bearer para o modo Online.
 * Em produção/normal: valida obrigatoriamente via Supabase Auth (`getUser(token)`).
 * Para testes automatizados locais em desenvolvimento (apenas quando `ONLINE_TEST_AUTH_SECRET`
 * é explicitamente injetado via variável de ambiente em NODE_ENV !== 'production'),
 * aceita tokens efêmeros assinados com aquele segredo de teste.
 */
export async function authenticateOnlineToken(token: string | null): Promise<{
  ok: boolean;
  user?: OnlineAuthUser;
  statusCode?: number;
  error?: string;
}> {
  if (!token) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Faça login na sua conta para acessar o modo Online.',
    };
  }

  // Suporte estritamente controlado para suite de validação local (desativado por padrão e em produção)
  const testSecret = process.env.ONLINE_TEST_AUTH_SECRET?.trim();
  if (process.env.NODE_ENV !== 'production' && testSecret && token.startsWith('test::')) {
    const parts = token.split('::');
    if (parts.length === 4 && parts[1] === testSecret && parts[2].length >= 3) {
      return {
        ok: true,
        user: {
          id: parts[2],
          displayName: parts[3] || 'Treinador Teste',
          supabaseClient: null,
        },
      };
    }
    return { ok: false, statusCode: 401, error: 'Token de teste inválido.' };
  }

  const env = getSupabaseEnv();
  if (!env) {
    return {
      ok: false,
      statusCode: 503,
      error: 'Supabase não configurado no servidor para autenticar sessões online.',
    };
  }

  try {
    const anon = createClient(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await anon.auth.getUser(token);
    if (error || !data.user) {
      return {
        ok: false,
        statusCode: 401,
        error: 'Sessão expirada ou inválida. Entre novamente na sua conta.',
      };
    }

    const userClient: SupabaseClient = createClient(env.url, env.anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    let displayName =
      (typeof data.user.user_metadata?.display_name === 'string' &&
        data.user.user_metadata.display_name.trim()) ||
      'Treinador';

    try {
      const { data: prof } = await userClient
        .from('profiles')
        .select('display_name')
        .eq('id', data.user.id)
        .maybeSingle();
      if (prof && typeof prof.display_name === 'string' && prof.display_name.trim()) {
        displayName = prof.display_name.trim();
      }
    } catch {
      // ignore profile lookup error
    }

    return {
      ok: true,
      user: {
        id: data.user.id,
        displayName,
        email: data.user.email ?? undefined,
        supabaseClient: userClient,
      },
    };
  } catch {
    return {
      ok: false,
      statusCode: 401,
      error: 'Não foi possível validar sua sessão online.',
    };
  }
}

async function requireOnlineAuth(
  req: AuthedOnlineRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  const auth = await authenticateOnlineToken(token);
  if (!auth.ok || !auth.user) {
    res.status(auth.statusCode ?? 401).json({ ok: false, error: auth.error });
    return;
  }
  req.onlineUser = auth.user;
  next();
}

function wrapAsync(
  fn: (req: AuthedOnlineRequest, res: Response, next: NextFunction) => Promise<void>
): express.RequestHandler {
  return (req, res, next) => {
    void fn(req as AuthedOnlineRequest, res, next).catch((err) => {
      console.error('[online] Unhandled route error:', err);
      if (!res.headersSent) {
        res.status(500).json({ ok: false, error: 'Erro interno no servidor online.' });
      }
    });
  };
}

export function createOnlineRouter(
  manager: OnlineMatchManager = sharedOnlineMatchManager
): express.Router {
  const router = express.Router();
  const jsonParser = express.json({ limit: '2mb' });

  // Compatível com Vercel Serverless (onde req.body pode já vir pré-parseado como objeto, string ou Buffer)
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (req.body !== undefined) {
      if (typeof req.body === 'string') {
        try {
          req.body = req.body.trim() ? JSON.parse(req.body) : {};
        } catch {
          res.status(400).json({ ok: false, error: 'Corpo JSON inválido.' });
          return;
        }
      } else if (Buffer.isBuffer(req.body)) {
        try {
          const text = req.body.toString('utf8');
          req.body = text.trim() ? JSON.parse(text) : {};
        } catch {
          res.status(400).json({ ok: false, error: 'Corpo JSON inválido.' });
          return;
        }
      }
      next();
      return;
    }
    jsonParser(req, res, (err) => {
      if (err) {
        res.status(400).json({ ok: false, error: 'Corpo JSON inválido.' });
        return;
      }
      next();
    });
  });

  // Perfil online, histórico de amistosos e salas ativas do usuário
  router.get(
    '/me',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const overview = await manager.getProfileAndOverview(req.onlineUser!);
      res.json({ ok: true, ...overview });
    })
  );

  // Criar desafio (gera código curto + sala de espera)
  router.post(
    '/challenges',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.createChallenge(req.onlineUser!, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({
          ok: false,
          error: result.error,
          ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        });
        return;
      }
      res.status(result.statusCode ?? 201).json({ ok: true, room: result.data });
    })
  );

  // Ler estado atual de uma sala (apenas participantes)
  router.get(
    '/challenges/:code',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.getRoomForUser(req.onlineUser!, req.params.code);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({
          ok: false,
          error: result.error,
          ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        });
        return;
      }
      res.json({ ok: true, room: result.data });
    })
  );

  // Entrar em um desafio por código/link
  router.post(
    '/challenges/:code/join',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.joinChallenge(req.onlineUser!, req.params.code, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({
          ok: false,
          error: result.error,
          ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        });
        return;
      }
      res.json({ ok: true, room: result.data });
    })
  );

  // Selecionar/atualizar time da carreira antes de marcar Pronto
  router.put(
    '/challenges/:code/team',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.selectTeamSnapshot(req.onlineUser!, req.params.code, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({
          ok: false,
          error: result.error,
          ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        });
        return;
      }
      res.json({ ok: true, room: result.data });
    })
  );

  // Marcar / desmarcar Pronto (congela snapshot imutável no servidor)
  router.post(
    '/challenges/:code/ready',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.setReady(req.onlineUser!, req.params.code, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({
          ok: false,
          error: result.error,
          ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        });
        return;
      }
      res.json({ ok: true, room: result.data });
    })
  );

  // Intenção: ajuste tático em tempo real
  router.post(
    '/challenges/:code/intents/tactics',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const forbidden = detectForbiddenMatchFields(req.body);
      if (forbidden) {
        res.status(400).json({ ok: false, error: forbidden });
        return;
      }
      const result = await manager.applyTacticsIntent(req.onlineUser!, req.params.code, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, room: result.data });
    })
  );

  // Intenção: substituição em tempo real
  router.post(
    '/challenges/:code/intents/sub',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.applySubstitutionIntent(req.onlineUser!, req.params.code, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, room: result.data });
    })
  );

  // Intenção: confirmar pronto no intervalo
  router.post(
    '/challenges/:code/intents/halftime-ready',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.markHalftimeReady(req.onlineUser!, req.params.code);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, room: result.data });
    })
  );

  // Intenção: reação rápida pré-definida
  router.post(
    '/challenges/:code/intents/reaction',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const reactionId =
        req.body && typeof req.body === 'object'
          ? (req.body as Record<string, unknown>).reactionId
          : null;
      const result = await manager.sendReaction(req.onlineUser!, req.params.code, reactionId);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, reaction: result.data });
    })
  );

  // Revanche (cria/entra em nova sala com os mesmos dois técnicos)
  router.post(
    '/challenges/:code/rematch',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.requestRematch(req.onlineUser!, req.params.code);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.status(result.statusCode ?? 200).json({ ok: true, room: result.data });
    })
  );

  // Cancelar sala (anfitrião) ou sair da espera (convidado)
  router.delete(
    '/challenges/:code',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.cancelOrLeaveRoom(req.onlineUser!, req.params.code);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, ...result.data });
    })
  );

  // --- Descoberta Interna, Presença, Fila Honesta, Salas Abertas, Convites e Privacidade ---

  router.post(
    '/presence',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.updatePresenceHeartbeat(req.onlineUser!, req.body);
      res.json(result);
    })
  );

  router.get(
    '/rooms/open',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const rooms = await manager.getOpenRoomsForUserAsync(req.onlineUser!);
      res.json({ ok: true, rooms, onlineCount: manager.countOnlineUsers() });
    })
  );

  router.get('/queue', requireOnlineAuth, (req: AuthedOnlineRequest, res) => {
    const queue = manager.getQueueStatusForUser(req.onlineUser!.id);
    res.json({ ok: true, queue });
  });

  router.post(
    '/queue/join',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.joinMatchmakingQueue(req.onlineUser!, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, ...result.data });
    })
  );

  router.post('/queue/leave', requireOnlineAuth, (req: AuthedOnlineRequest, res) => {
    const queue = manager.leaveMatchmakingQueue(req.onlineUser!.id);
    res.json({ ok: true, queue });
  });

  router.get(
    '/users/search',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const users = await manager.searchUsers(req.onlineUser!, q);
      res.json({ ok: true, users });
    })
  );

  router.get(
    '/invites',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const data = await manager.listInvitesForUserAsync(req.onlineUser!);
      res.json({ ok: true, ...data });
    })
  );

  router.post(
    '/invites',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.sendDirectInvite(req.onlineUser!, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.status(result.statusCode ?? 201).json({ ok: true, invite: result.data });
    })
  );

  router.post(
    '/invites/:id/accept',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.acceptDirectInvite(req.onlineUser!, req.params.id, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({
          ok: false,
          error: result.error,
          ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        });
        return;
      }
      res.json({ ok: true, ...result.data });
    })
  );

  router.post(
    '/invites/:id/decline',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.declineDirectInvite(req.onlineUser!, req.params.id);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, invite: result.data });
    })
  );

  router.post(
    '/invites/:id/cancel',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.cancelDirectInvite(req.onlineUser!, req.params.id);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, invite: result.data });
    })
  );

  router.get(
    '/privacy',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const settings = await manager.getPrivacySettings(req.onlineUser!);
      res.json({ ok: true, settings });
    })
  );

  router.put(
    '/privacy',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.updatePrivacySettings(req.onlineUser!, req.body);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, settings: result.data });
    })
  );

  router.post(
    '/friends/:targetUserId',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.setFriendStatus(req.onlineUser!, req.params.targetUserId, true);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, settings: result.data });
    })
  );

  router.delete(
    '/friends/:targetUserId',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.setFriendStatus(req.onlineUser!, req.params.targetUserId, false);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, settings: result.data });
    })
  );

  router.post(
    '/blocks/:targetUserId',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.setBlockStatus(req.onlineUser!, req.params.targetUserId, true);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, settings: result.data });
    })
  );

  router.delete(
    '/blocks/:targetUserId',
    requireOnlineAuth,
    wrapAsync(async (req, res) => {
      const result = await manager.setBlockStatus(req.onlineUser!, req.params.targetUserId, false);
      if (!result.ok) {
        res.status(result.statusCode ?? 400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, settings: result.data });
    })
  );

  return router;
}

function sendWs(ws: WebSocket, msg: OnlineServerWsMessage): void {
  if (ws.readyState === ws.OPEN) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ignore send errors on closing socket
    }
  }
}

/**
 * Conecta o servidor WebSocket autoritativo em `/ws/online` na mesma porta HTTP (3000)
 * usando `noServer: true` para coexistir perfeitamente com o Vite dev server sem conflitos.
 */
export function attachOnlineWebSocketServer(
  httpServer: http.Server,
  manager: OnlineMatchManager = sharedOnlineMatchManager
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });

  httpServer.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath !== '/ws/online') {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    let authedUser: OnlineAuthUser | null = null;
    let joinedRoomCode: string | null = null;
    let isAlive = true;

    const authTimeout = setTimeout(() => {
      if (!authedUser) {
        sendWs(ws, { type: 'auth:error', error: 'Tempo limite de autenticação excedido.' });
        ws.close(4001, 'Auth timeout');
      }
    }, 10_000);
    authTimeout.unref?.();

    const heartbeatTimer = setInterval(() => {
      if (!isAlive) {
        ws.terminate();
        return;
      }
      isAlive = false;
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }, 12_000);
    heartbeatTimer.unref?.();

    ws.on('pong', () => {
      isAlive = true;
    });

    ws.on('message', async (rawData) => {
      isAlive = true;
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(rawData));
      } catch {
        sendWs(ws, { type: 'intent:rejected', action: 'parse', error: 'Mensagem inválida.' });
        return;
      }

      if (!parsed || typeof parsed !== 'object') return;
      const msg = parsed as OnlineClientWsMessage & Record<string, unknown>;

      // Bloqueia qualquer tentativa de injeção de placar/resultado via WebSocket
      const forbidden = detectForbiddenMatchFields(msg);
      if (forbidden) {
        sendWs(ws, { type: 'intent:rejected', action: String(msg.type || 'unknown'), error: forbidden });
        return;
      }

      if (msg.type === 'ping') {
        sendWs(ws, {
          type: 'pong',
          serverTimeMs: Date.now(),
          clientTimeMs: typeof msg.clientTimeMs === 'number' ? msg.clientTimeMs : Date.now(),
        });
        return;
      }

      if (msg.type === 'auth') {
        const token = typeof msg.accessToken === 'string' ? msg.accessToken.trim() : null;
        const authRes = await authenticateOnlineToken(token);
        if (!authRes.ok || !authRes.user) {
          sendWs(ws, { type: 'auth:error', error: authRes.error || 'Não autorizado.' });
          ws.close(4003, 'Unauthorized');
          return;
        }

        // Modo 1: Canal global de presença / convites / fila / salas abertas (sem roomCode)
        if (!msg.roomCode) {
          if (authedUser && joinedRoomCode) {
            manager.handleSocketDetach(authedUser.id, joinedRoomCode, ws);
            joinedRoomCode = null;
          }
          authedUser = authRes.user;
          clearTimeout(authTimeout);
          const init = await manager.handleGlobalSocketAttach(
            authedUser,
            ws,
            msg.presence && typeof msg.presence === 'object'
              ? (msg.presence as { managerName?: string; club?: unknown; overallXI?: unknown })
              : undefined
          );
          sendWs(ws, {
            type: 'presence:ready',
            userId: authedUser.id,
            serverTimeMs: Date.now(),
            openRooms: init.openRooms,
            receivedInvites: init.receivedInvites,
            sentInvites: init.sentInvites,
            queue: init.queue,
            onlineCount: init.onlineCount,
          });
          return;
        }

        // Modo 2: Canal dedicado de uma sala específica
        const roomCode = sanitizeRoomCode(msg.roomCode);
        if (!roomCode) {
          sendWs(ws, { type: 'auth:error', error: 'Código de sala inválido.' });
          return;
        }

        if (authedUser && joinedRoomCode && joinedRoomCode !== roomCode) {
          manager.handleSocketDetach(authedUser.id, joinedRoomCode, ws);
        }

        const attached = await manager.handleSocketAttach(authRes.user, roomCode, ws);
        if (!attached.ok || !attached.data) {
          sendWs(ws, {
            type: 'auth:error',
            error: attached.error || 'Não foi possível entrar na sala.',
            ...(attached.errorCode ? { code: attached.errorCode } : {}),
          });
          return;
        }

        authedUser = authRes.user;
        joinedRoomCode = roomCode;
        clearTimeout(authTimeout);
        sendWs(ws, { type: 'auth:ok', userId: authedUser.id, room: attached.data });
        return;
      }

      if (!authedUser) {
        sendWs(ws, { type: 'auth:error', error: 'Autentique-se antes de enviar intenções.' });
        return;
      }

      if (msg.type === 'presence:update') {
        await manager.updatePresenceHeartbeat(authedUser, {
          managerName: msg.managerName,
          club: msg.club,
          overallXI: msg.overallXI,
        });
        return;
      }

      if (!joinedRoomCode) {
        sendWs(ws, { type: 'intent:rejected', action: String(msg.type), error: 'Conecte-se a uma sala para enviar ações de partida.' });
        return;
      }

      if (msg.type === 'room:sync_request') {
        const view = manager.getRoomViewSync(authedUser.id, joinedRoomCode);
        if (view) {
          sendWs(ws, { type: 'room:state', room: view });
        }
        return;
      }

      if (msg.type === 'intent:tactics') {
        const res = await manager.applyTacticsIntent(authedUser, joinedRoomCode, msg.patch);
        if (!res.ok) {
          sendWs(ws, {
            type: 'intent:rejected',
            action: 'tactics',
            error: res.error || 'Ajuste tático recusado.',
          });
        }
        return;
      }

      if (msg.type === 'intent:sub') {
        const res = await manager.applySubstitutionIntent(authedUser, joinedRoomCode, {
          outPlayerId: msg.outPlayerId,
          inPlayerId: msg.inPlayerId,
        });
        if (!res.ok) {
          sendWs(ws, {
            type: 'intent:rejected',
            action: 'sub',
            error: res.error || 'Substituição recusada.',
          });
        }
        return;
      }

      if (msg.type === 'intent:halftime_ready') {
        const res = await manager.markHalftimeReady(authedUser, joinedRoomCode);
        if (!res.ok) {
          sendWs(ws, {
            type: 'intent:rejected',
            action: 'halftime_ready',
            error: res.error || 'Ação de intervalo recusada.',
          });
        }
        return;
      }

      if (msg.type === 'intent:reaction') {
        const res = await manager.sendReaction(authedUser, joinedRoomCode, msg.reactionId);
        if (!res.ok) {
          sendWs(ws, {
            type: 'intent:rejected',
            action: 'reaction',
            error: res.error || 'Reação recusada.',
          });
        }
        return;
      }

      sendWs(ws, {
        type: 'intent:rejected',
        action: String((msg as Record<string, unknown>).type || 'unknown'),
        error: 'Tipo de intenção não reconhecido pelo servidor.',
      });
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      clearInterval(heartbeatTimer);
      if (authedUser) {
        if (joinedRoomCode) {
          manager.handleSocketDetach(authedUser.id, joinedRoomCode, ws);
        } else {
          manager.handleGlobalSocketDetach(authedUser.id, ws);
        }
      }
    });
  });

  return wss;
}
