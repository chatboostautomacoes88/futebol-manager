export type Division = 'A' | 'B';

export type PlayerPosition = 'GOL' | 'ZAG' | 'LAT' | 'MEI' | 'ATA';

export type SquadSlotRole = 'TITULAR' | 'RESERVA' | 'BASE';

export type CrestPattern =
  | 'vertical-stripes'
  | 'horizontal-hoops'
  | 'diagonal-sash'
  | 'halves'
  | 'solid-border'
  | 'tricolor';

export type JerseyPattern =
  | 'lisa'
  | 'listrada-vertical'
  | 'listrada-horizontal'
  | 'faixa-diagonal'
  | 'faixa-horizontal';

export type FormationId = '4-3-3' | '4-4-2' | '4-2-3-1' | '3-5-2' | '4-1-4-1' | '5-3-2';

export type Mentality = 'Retranca' | 'Equilibrado' | 'Ofensivo';

export type PassingStyle = 'Curto' | 'Misto' | 'Longo';

export type PressingStyle = 'Leve' | 'Normal' | 'Pressão Alta';

export type NavSection =
  | 'overview'
  | 'matchday'
  | 'squad'
  | 'training'
  | 'calendar'
  | 'competitions'
  | 'market'
  | 'finances'
  | 'board'
  | 'online'
  | 'editor'
  | 'save';

export interface PlayerAttributes {
  ataque: number; // 1 - 99
  defesa: number; // 1 - 99
  passe: number; // 1 - 99
  fisico: number; // 1 - 99
  goleiro: number; // 1 - 99
  moral: number; // 1 - 100
  energia: number; // 1 - 100
}

export interface PlayerCompetitionStats {
  jogos: number;
  gols: number;
  assistencias: number;
  cartoesAmarelos: number;
  cartoesVermelhos: number;
  notaMedia: number;
  amarelosAcumulados?: number; // 0..2 nesta competição; zera ao atingir 3 (1 jogo de suspensão)
}

export interface PlayerSeasonStats {
  jogos: number;
  minutos?: number;
  gols: number;
  assistencias: number;
  cartoesAmarelos: number;
  cartoesVermelhos: number;
  notaMedia: number;
  amarelosAcumulados?: number; // 0..2; zera ao atingir 3 (1 jogo de suspensão)
  /** Estatísticas discriminadas por competitionId na temporada atual */
  porCompeticao?: Record<string, PlayerCompetitionStats>;
}

export type GameDifficulty = 'FACIL' | 'DIFICIL';

export type SquadRolePromise = 'ESTRELA' | 'TITULAR' | 'ROTACAO' | 'PROMESSA';

export type TransferPaymentMode = 'A_VISTA' | 'PARCELADO';

export interface IncomingTransferOffer {
  id: string;
  playerId: string;
  buyerClubId: string;
  valorBRL: number;
  data: string;
  expiraEm: string;
  status: 'PENDENTE' | 'ACEITA' | 'RECUSADA';
  mensagem: string;
  tipo?: 'COMPRA' | 'EMPRESTIMO';
  salarioPercentualClubeDestino?: number; // 0..100 (para propostas de empréstimo)
  opcaoCompraBRL?: number | null; // opção de compra ao fim do empréstimo
  contrapropostaCount?: number;
}

export type SponsorshipSector =
  | 'INTELIGENCIA_ARTIFICIAL'
  | 'CASA_APOSTAS'
  | 'MULTINACIONAL'
  | 'FINANCAS_FINTECH'
  | 'AUTOMOTIVO_AVIACAO'
  | 'ENERGIA_TELECOM'
  | 'CONSUMO_VAREJO';

export interface SponsorOffer {
  id: string;
  empresa: string;
  sigla: string;
  setor: SponsorshipSector;
  setorLabel: string;
  corMarca: string;
  descricao: string;
  valorAnualBRL: number; // entre 30M e 300M
  valorMensalBRL: number;
  luvasAssinaturaBRL: number;
  bonusTituloBRL: number;
  duracaoAnos: 1 | 2 | 3;
  multaRescisoriaBRL: number;
  perfilContrato: 'CURTO_AGRESSIVO' | 'EQUILIBRADO' | 'LONGO_ESTAVEL' | 'BONUS_PERFORMANCE';
  recebidaEm?: string;
  expiraEm?: string;
  ehRenovacao?: boolean;
}

export interface ActiveSponsorContract {
  id: string;
  empresa: string;
  sigla: string;
  setor: SponsorshipSector;
  setorLabel: string;
  corMarca: string;
  descricao: string;
  valorAnualBRL: number;
  valorMensalBRL: number;
  luvasAssinaturaBRL: number;
  bonusTituloBRL: number;
  duracaoAnos: 1 | 2 | 3;
  anoInicio: number;
  anoFim: number;
  assinadoEm: string;
  multaRescisoriaBaseBRL: number;
  ultimoMesPago?: string; // YYYY-MM
  totalRecebidoBRL: number;
}

export interface PlayerTransferRequest {
  id: string;
  playerId: string;
  data: string;
  motivo: string;
  status: 'PENDENTE' | 'ATENDIDO' | 'RECUSADO' | 'RESOLVIDO_RENOVACAO';
}

export interface NewsItem {
  id: string;
  data: string;
  titulo: string;
  resumo: string;
  tipo:
    | 'CONTRATACAO'
    | 'VENDA'
    | 'CLUBE'
    | 'PROPOSTA'
    | 'PATROCINIO'
    | 'RENOVACAO'
    | 'INSATISFACAO'
    | 'FINANCEIRO'
    | 'LESAO'
    | 'SUSPENSAO'
    | 'RESULTADO'
    | 'DESTAQUE'
    | 'RECORDE'
    | 'BASE'
    | 'DIRETORIA';
  /** Chave estável para deduplicar e atualizar o mesmo evento quando muda de estado */
  eventKey?: string;
  playerId?: string;
  clubId?: string;
  fromClubId?: string;
  valor?: number;
}

export type PlayerInjurySeverity = 'LEVE' | 'MODERADA' | 'GRAVE';

export type TrainingFocus = 'FISICO' | 'TECNICO' | 'TATICO' | 'DESCANSO';

export interface PlayerAttributeProgress {
  ataque: number;
  defesa: number;
  passe: number;
  fisico: number;
  goleiro: number;
}

export interface PlayerLoanInfo {
  clubeOrigemId: string;
  clubeDestinoId: string;
  ateTemporada: number;
  salarioPercentualClubeDestino: number; // 0..100
  iniciadoEm: string; // ISO YYYY-MM-DD
  taxaEmprestimoBRL?: number;
  opcaoCompraBRL?: number | null;
}

export interface TransferObligation {
  id: string;
  tipo: 'PARCELA' | 'BONUS_META';
  playerId: string;
  playerNome: string;
  otherClubId: string;
  otherClubNome: string;
  valorRestanteBRL: number;
  parcelaMensalBRL?: number;
  parcelasRestantes?: number;
  metaDescricao?: string;
  metaJogosAlvo?: number;
  metaParticipacoesAlvo?: number;
  ultimoMesCobrado?: string;
  criadoEm: string;
  /** Valor acumulado de parcelas vencidas e não pagas (com mora) */
  valorAtrasadoBRL?: number;
  /** Meses consecutivos com parcela em atraso nesta obrigação */
  mesesEmAtraso?: number;
}

export interface MarketTransferRecord {
  id: string;
  data: string;
  tipo: 'COMPRA' | 'TROCA' | 'EMPRESTIMO' | 'LIVRE' | 'OPCAO_COMPRA' | 'FIM_CONTRATO';
  playerId: string;
  playerNome: string;
  posicao: PlayerPosition;
  overall: number;
  idade: number;
  fromClubId: string | null;
  fromClubNome: string;
  toClubId: string | null;
  toClubNome: string;
  valorBRL: number;
  detalhe?: string;
  envolveUsuario?: boolean;
}

export interface WeeklyTrainingEvolutionEntry {
  playerId: string;
  playerNome: string;
  posicao: PlayerPosition;
  idade: number;
  deltaOvr: number;
  newOverall: number;
  atributosAlterados: string[];
  direcao: 'SUBIU' | 'CAIU';
}

export interface WeeklyTrainingReport {
  semanaData: string; // ISO YYYY-MM-DD
  foco: TrainingFocus;
  energiaMediaDelta: number;
  moralMediaDelta: number;
  evolucoes: WeeklyTrainingEvolutionEntry[];
}

export interface ClubTrainingState {
  focoSemanal: TrainingFocus;
  ultimaSemanaProcessada?: string; // ISO YYYY-MM-DD
  historicoRecente?: WeeklyTrainingReport[];
}

export interface YouthProspect {
  id: string;
  clubId: string;
  nome: string;
  idade: number;
  nacionalidade: string;
  pePreferido: 'Direito' | 'Esquerdo' | 'Ambidestro';
  posicao: PlayerPosition;
  posicoesSecundarias: PlayerPosition[];
  atributos: PlayerAttributes;
  overall: number;
  potencialEstimadoMin: number;
  potencialEstimadoMax: number;
  potencialOculto: number;
  anoFornada: number;
  destaque: string;
  progressoBase?: number;
}

export interface Player {
  id: string;
  clubId: string; // clubId ou 'FREE_AGENT' para jogador livre
  nome: string;
  idade: number;
  dataNascimento?: string;
  nacionalidade: string;
  pePreferido: 'Direito' | 'Esquerdo' | 'Ambidestro';
  posicao: PlayerPosition;
  posicaoDetalhada?: string;
  posicoesSecundarias: PlayerPosition[];
  numeroCamisa: number;
  ehBaseOuCoringa: boolean;
  atributos: PlayerAttributes;
  overall: number;
  potencial: number;
  /** Teto oculto real de evolução (pode superar ou ficar abaixo da estimativa inicial) */
  potencialOculto?: number;
  /** Acumulador interno (-100..+100) para evolução/declínio gradual por treino e jogos */
  progressoAtributos?: PlayerAttributeProgress;
  /** Variação líquida de OVR nesta temporada (ex.: +2, -1) */
  evolucaoTemporada?: number;
  /** Metadados quando o atleta está cedido por empréstimo para ganhar minutos */
  emprestimo?: PlayerLoanInfo | null;
  valorMercado: number; // em R$
  salarioMensal: number; // em R$
  contratoAteAno: number;
  /** Multa rescisória contratual (em R$). Quando ausente, calculada de forma determinística pelo motor. */
  clausulaRescisaoBRL?: number;
  listadoTransferencia: boolean;
  /** Data ISO (YYYY-MM-DD) em que o atleta foi colocado na lista de transferências */
  listadoEmData?: string;
  /** Valor pedido definido pelo técnico ao listar o atleta (em R$) */
  valorPedidoBRL?: number;
  listadoEmprestimo?: boolean;
  lesionadoRodadas: number;
  lesaoGravidade?: PlayerInjurySeverity;
  lesaoDescricao?: string;
  lesaoRetornoData?: string; // ISO YYYY-MM-DD estimado
  suspensoRodadas: number;
  /** Jogos de suspensão restantes discriminados por competitionId */
  suspensoPorCompeticao?: Record<string, number>;
  estatisticas: PlayerSeasonStats;
  papelElenco?: SquadRolePromise;
  pediuTransferencia?: boolean;
  motivoInsatisfacao?: string;
}

export interface SavedTacticSlot {
  id: string;
  nome: string;
  formacao: FormationId;
  mentalidade: Mentality;
  estiloPasse: PassingStyle;
  marcacao: PressingStyle;
  titularesIds: string[];
  reservasIds: string[];
  salvoEm: string;
}

export interface ClubTactics {
  formacao: FormationId;
  mentalidade: Mentality;
  estiloPasse: PassingStyle;
  marcacao: PressingStyle;
  titularesIds: string[]; // até 11 player IDs ordenados pela formação
  reservasIds: string[]; // até 12 reservas relacionados para o banco
  capitaoId?: string;
  taticasSalvas?: SavedTacticSlot[];
}

export interface Club {
  id: string;
  nome: string;
  nomeCurto?: string;
  nomeCompleto: string;
  sigla: string;
  estado: string;
  cidade: string;
  divisao: Division;
  corPrimaria: string;
  corSecundaria: string;
  corTerciaria?: string;
  padraoEscudo: CrestPattern;
  padraoCamisa?: JerseyPattern;
  estadio: string;
  capacidade: number;
  reputacao: number; // 1 - 100
  orcamentoInicial: number; // em R$ (caixa/transferências)
  orcamentoAtual: number; // em R$
  expectativaDiretoria: string;
  tatica: ClubTactics;
  logoUrl?: string;
  escudoUrl?: string;
  pais?: string;
  confederacao?: 'CONMEBOL' | 'UEFA' | 'CONCACAF' | 'AFC' | 'CAF' | 'OFC';
  ehClubeAuxiliar?: boolean;
}

export type CompetitionType = 'LEAGUE' | 'CUP';

export type CompetitionCategory =
  | 'BRASILEIRAO'
  | 'ESTADUAL'
  | 'COPA_BRASIL'
  | 'SUPERCOPA_BRASIL'
  | 'LIBERTADORES'
  | 'SUL_AMERICANA'
  | 'RECOPA_SULAMERICANA'
  | 'MUNDIAL';

export interface Competition {
  id: string;
  nome: string;
  nomeCurto: string;
  sigla?: string;
  corDestaque?: string;
  categoria?: CompetitionCategory;
  estado?: string;
  tipo: CompetitionType;
  formato?: string;
  divisao?: Division;
  temporada: number;
  totalRodadas: number;
  rodadaAtual: number;
  faseAtual?: string;
  campeaoClubId?: string;
  logoUrl?: string;
  trophyUrl?: string;
  trofeuUrl?: string;
  clubIds: string[];
  grupos?: Record<string, string[]>; // ex: { 'Grupo A': [...4 clubIds] }
  regulamento: {
    vagasLibertadores?: number;
    vagasPreLibertadores?: number;
    vagasSulAmericana?: number;
    vagasAcesso?: number;
    zonaRebaixamento: number;
  };
}

export type MatchEventType =
  | 'GOL'
  | 'GOL_PENALTI'
  | 'GOL_CONTRA'
  | 'ASSISTENCIA'
  | 'CARTAO_AMARELO'
  | 'CARTAO_VERMELHO'
  | 'SUBSTITUICAO'
  | 'LESAO'
  | 'DEFESA_DIFICIL'
  | 'PENALTI_DISPUTA'
  | 'LANCE'
  | 'TATICA'
  | 'MARCO';

export interface MatchEvent {
  id: string;
  minuto: number;
  tipo: MatchEventType;
  clubId: string;
  playerId: string;
  playerNome: string;
  assistPlayerId?: string;
  assistPlayerNome?: string;
  subOutPlayerId?: string;
  subOutPlayerNome?: string;
  gravidadeLesao?: 'LEVE' | 'GRAVE';
  cartaoTipo?: 'AMARELO' | 'SEGUNDO_AMARELO' | 'VERMELHO_DIRETO';
  descricao: string;
}

export interface MatchStats {
  posseHome: number;
  posseAway: number;
  finalizacoesHome: number;
  finalizacoesAway: number;
  chutesNoAlvoHome: number;
  chutesNoAlvoAway: number;
  xgHome?: number;
  xgAway?: number;
  faltasHome: number;
  faltasAway: number;
  escanteiosHome: number;
  escanteiosAway: number;
  cartoesAmarelosHome: number;
  cartoesAmarelosAway: number;
  cartoesVermelhosHome: number;
  cartoesVermelhosAway: number;
}

export type FixtureStatus = 'AGENDADO' | 'EM_ANDAMENTO' | 'FINALIZADO';

export interface Fixture {
  id: string;
  competitionId: string;
  rodada: number;
  fase?: string; // ex: 'Fase de Grupos', '1ª Fase', 'Oitavas', 'Quartas', 'Semifinal', 'Final'
  grupo?: string; // ex: 'Grupo A'
  perna?: 1 | 2; // 1 = Ida, 2 = Volta
  tieId?: string; // identificador do confronto ida e volta
  isMataMata?: boolean;
  data: string; // ISO YYYY-MM-DD
  horario: string; // HH:mm
  estadio: string;
  homeClubId: string;
  awayClubId: string;
  homeGols: number | null;
  awayGols: number | null;
  penaltisHome?: number | null;
  penaltisAway?: number | null;
  status: FixtureStatus;
  publico?: number;
  renda?: number;
  stats?: MatchStats;
  eventos: MatchEvent[];
}

export interface StandingRow {
  clubId: string;
  posicao: number;
  pontos: number;
  jogos: number;
  vitorias: number;
  empates: number;
  derrotas: number;
  golsPro: number;
  golsContra: number;
  saldoGols: number;
  aproveitamento: number; // 0 - 100
  ultimosJogos: ('V' | 'E' | 'D')[];
}

export type FinancialTransactionCategory =
  | 'ORCAMENTO_INICIAL'
  | 'BILHETERIA'
  | 'TRANSFERENCIA'
  | 'SALARIOS'
  | 'PATROCINIO'
  | 'COTA_TV'
  | 'PREMIACAO'
  | 'OPERACIONAL'
  | 'MANUTENCAO'
  | 'EMPRESTIMO_BANCARIO';

export interface FinancialTransaction {
  id: string;
  data: string;
  descricao: string;
  categoria: FinancialTransactionCategory;
  valor: number; // positivo = receita, negativo = despesa
}

export type BankLoanLineId = 'EMERGENCIAL' | 'CAPITAL_GIRO' | 'REESTRUTURACAO';

export type BankLoanStatus = 'ATIVO' | 'EM_ATRASO' | 'QUITADO';

export interface BankLoanContract {
  id: string;
  linha: BankLoanLineId;
  linhaLabel: string;
  bancoNome: string;
  principalOriginalBRL: number;
  saldoPrincipalBRL: number;
  taxaJurosMensal: number; // ex.: 0.028 (2,8% a.m.)
  parcelaMensalBRL: number;
  totalParcelas: number;
  parcelasPagas: number;
  valorAtrasadoBRL: number;
  mesesEmAtraso: number;
  contratadoEm: string; // ISO YYYY-MM-DD
  ultimoMesCobrado?: string; // YYYY-MM
  status: BankLoanStatus;
}

export type TransferBanReason =
  | 'CALOTE_TRANSFERENCIA'
  | 'CALOTE_BANCARIO'
  | 'CAIXA_NEGATIVO_PROLONGADO';

export interface TransferBanState {
  ativo: boolean;
  motivo: TransferBanReason | null;
  descricao: string;
  iniciadoEm?: string;
  dividaPendenteBRL: number;
  credorNome?: string;
  mesesCaloteConsecutivos: number;
  resolvidoEm?: string;
}

export type FinancialCrisisLevel = 'SAUDAVEL' | 'ALERTA' | 'CRITICO' | 'RISCO_DEMISSAO';

export interface SalaryCapAdjustmentEntry {
  playerId: string;
  playerNome: string;
  posicao: PlayerPosition;
  overall: number;
  clubId: string;
  salarioAnterior: number;
  salarioNovo: number;
  tetoPosicao: number;
}

export interface SalaryScaleMigrationReport {
  aplicadoEm: string;
  totalAjustadosGlobal: number;
  economiaMensalUsuarioBRL: number;
  ajustadosUsuario: SalaryCapAdjustmentEntry[];
  dispensado?: boolean;
}

export interface ClubFinancialState {
  /** Último mês (YYYY-MM) cujo fechamento mensal (folha + custos operacionais) já foi debitado */
  ultimoMesFechado?: string;
  /** Quantos fechamentos mensais consecutivos terminaram com caixa negativo */
  mesesCaixaNegativoConsecutivos: number;
  /** Bloqueio de novas contratações quando o Transfer Ban está ativo */
  bloqueioContratacoes: boolean;
  /** Estado detalhado do Transfer Ban (CNRD / FIFA / Fair Play) */
  transferBan?: TransferBanState;
  /** Nível de gravidade financeira monitorado pela diretoria */
  nivelCrise: FinancialCrisisLevel;
  /** Índice 0..100 de risco de demissão por insolvência financeira (integra com confiança da diretoria) */
  riscoDemissaoFinanceira: number;
  /** Meses consecutivos em insolvência grave (calote grave ou déficit prolongado com crédito esgotado) */
  mesesInsolvenciaGraveConsecutivos?: number;
  /** Data ISO do último comunicado oficial da diretoria sobre crise financeira */
  ultimoAlertaDiretoriaEm?: string;
  /** Relatório de migração de contratos acima do teto por posição ao abrir saves antigos */
  migracaoSalarial?: SalaryScaleMigrationReport;
}

export type BoardObjectiveCategory = 'LIGA' | 'COPAS' | 'FINANCEIRO' | 'BASE';

export type BoardObjectiveStatus =
  | 'SUPERADO'
  | 'CUMPRIDO'
  | 'NO_CAMINHO'
  | 'EM_RISCO'
  | 'FRACASSADO';

export type BoardObjectiveImportance = 'PRIORITARIO' | 'IMPORTANTE' | 'SECUNDARIO';

export interface BoardObjective {
  id: string;
  categoria: BoardObjectiveCategory;
  titulo: string;
  descricao: string;
  importancia: BoardObjectiveImportance;
  status: BoardObjectiveStatus;
  progressoTexto: string;
  /** Progresso numérico 0..100 para barra visual */
  progressoPct: number;
  /** Parâmetros numéricos alvo para cálculo objetivo */
  metaPosicaoMax?: number;
  metaFaseCopa?: 'OITAVAS' | 'QUARTAS' | 'SEMIFINAL' | 'FINAL' | 'TITULO';
  metaCaixaMinBRL?: number;
  metaBasePromovidos?: number;
  metaBaseJogos?: number;
}

export type BoardMeetingKind =
  | 'BOAS_VINDAS'
  | 'SEQUENCIA_RUIM'
  | 'CONFIANCA_BAIXA'
  | 'CRISE_FINANCEIRA'
  | 'ULTIMATO'
  | 'ELOGIO'
  | 'AVALIACAO_FINAL'
  | 'DEMISSAO';

export type BoardResponseOptionId =
  | 'PROMETER_RECUPERACAO'
  | 'PEDIR_PACIENCIA'
  | 'AJUSTAR_TATICA'
  | 'CONFIRMAR';

export interface BoardMeetingRecord {
  id: string;
  data: string;
  tipo: BoardMeetingKind;
  titulo: string;
  mensagem: string;
  deltaConfianca?: number;
  respondida: boolean;
  respostaEscolhida?: BoardResponseOptionId;
  respostaTexto?: string;
  exigeResposta?: boolean;
}

export interface BoardUltimatum {
  id: string;
  criadoEm: string;
  motivo: string;
  jogosRestantes: number;
  jogosTotal: number;
  pontosAlvo: number;
  pontosObtidos: number;
  vitoriasAlvo?: number;
  vitoriasObtidas?: number;
  ativo: boolean;
}

export interface BoardConfidenceLogEntry {
  data: string;
  evento: string;
  delta: number;
  confiancaResultante: number;
}

export interface ClubJobOffer {
  id: string;
  clubId: string;
  clubNome: string;
  clubSigla: string;
  divisao: Division;
  reputacao: number;
  posicaoAtual: number;
  orcamentoAtual: number;
  expectativaDiretoria: string;
  confiancaInicial: number;
  mensagem: string;
}

export type BoardSeasonGrade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';

export type BoardSeasonVerdict =
  | 'SUPEROU_META'
  | 'CUMPRIU_META'
  | 'PARCIAL'
  | 'ABAIXO_ESPERADO'
  | 'FRACASSO';

export interface BoardSeasonEvaluation {
  ano: number;
  clubId: string;
  clubNome: string;
  nota: BoardSeasonGrade;
  veredito: BoardSeasonVerdict;
  titulo: string;
  resumo: string;
  confiancaFinal: number;
  bonusOrcamentoBRL: number;
  deltaReputacaoTecnico: number;
  deltaReputacaoClube: number;
  objetivosResumo: Array<{
    categoria: BoardObjectiveCategory;
    titulo: string;
    status: BoardObjectiveStatus;
    progressoTexto: string;
  }>;
}

export interface BoardState {
  temporadaAno: number;
  clubId: string;
  /** 0..100; 0 dispara demissão */
  confianca: number;
  /** Contadores de sequência para reuniões e avisos */
  derrotasConsecutivas: number;
  jogosSemVencer: number;
  vitoriasConsecutivas: number;
  /** Jovens da base promovidos nesta temporada */
  jovensPromovidosTemporada: number;
  objetivos: BoardObjective[];
  reunioes: BoardMeetingRecord[];
  ultimatoAtivo?: BoardUltimatum | null;
  historicoConfianca: BoardConfidenceLogEntry[];
  avaliacoesPassadas?: BoardSeasonEvaluation[];
  /** Estado de demissão ativa (bloqueia avanço até aceitar novo clube) */
  demitido: boolean;
  demitidoEm?: string;
  motivoDemissao?: string;
  ofertasNovoClube?: ClubJobOffer[];
  /** Último mês financeiro processado pela diretoria */
  ultimoMesFinanceiroAvaliado?: string;
}

export interface SeasonState {
  ano: number;
  dataAtual: string; // YYYY-MM-DD
  rodadaAtualSerieA: number;
  rodadaAtualSerieB: number;
  janelaTransferenciasAberta: boolean;
  competicoes: Competition[];
  partidas: Fixture[];
  classificacoes: Record<string, StandingRow[]>; // competitionId -> StandingRow[]
  /** Registra se ligas ainda não iniciadas (0 rodadas jogadas) de um save antigo foram regeneradas com o gerador Berger equilibrado */
  tabelaEquilibradaRegenerada?: {
    ano: number;
    competicoes: string[];
  };
}

export interface SeasonHistoryEntry {
  ano: number;
  campeaoSerieAId: string;
  campeaoSerieANome: string;
  campeaoSerieBId: string;
  campeaoSerieBNome: string;
  campeaoCopaBrasilId?: string;
  campeaoCopaBrasilNome?: string;
  campeaoSupercopaBrasilId?: string;
  campeaoSupercopaBrasilNome?: string;
  campeaoLibertadoresId?: string;
  campeaoLibertadoresNome?: string;
  campeaoSulAmericanaId?: string;
  campeaoSulAmericanaNome?: string;
  campeaoRecopaSulAmericanaId?: string;
  campeaoRecopaSulAmericanaNome?: string;
  campeaoMundialId?: string;
  campeaoMundialNome?: string;
  artilheiroSerieANome: string;
  artilheiroSerieAClubId: string;
  artilheiroSerieAGols: number;
  artilheiroSerieBNome: string;
  artilheiroSerieBClubId: string;
  artilheiroSerieBGols: number;
  rebaixadosIds: string[];
  promovidosIds: string[];
  posicaoUsuario: number;
  divisaoUsuario: Division;
  pontosUsuario: number;
}

export interface CareerSave {
  schemaVersion: number;
  id: string;
  criadoEm: string;
  atualizadoEm: string;
  nomeTecnico: string;
  clubIdUsuario: string;
  clubes: Club[];
  jogadores: Player[];
  temporada: SeasonState;
  financasHistorico: FinancialTransaction[];
  elencosCustomizadosIds: string[]; // clubIds que tiveram elenco importado via JSON
  historicoTemporadas?: SeasonHistoryEntry[];
  noticias?: NewsItem[];
  dificuldade?: GameDifficulty;
  propostasRecebidas?: IncomingTransferOffer[];
  patrocinioAtivo?: ActiveSponsorContract | null;
  ofertasPatrocinio?: SponsorOffer[];
  pedidosTransferencia?: PlayerTransferRequest[];
  financasEstado?: ClubFinancialState;
  treino?: ClubTrainingState;
  baseJogadores?: YouthProspect[];
  ultimoAnoFornadaBase?: number;
  obrigacoesTransferencia?: TransferObligation[];
  emprestimosBancarios?: BankLoanContract[];
  movimentacoesMercado?: MarketTransferRecord[];
  diretoria?: BoardState;
  /** Reputação pessoal do treinador (0..100), evolui com metas e títulos e define propostas pós-demissão */
  reputacaoTecnico?: number;
  /** Versão do pacote de dados com a qual esta carreira foi criada (imutável por edições futuras de pacotes) */
  dataPackId?: string;
  dataPackName?: string;
  dataPackVersion?: string;
  /** Clubes auxiliares customizados (Estaduais, Copa do Brasil, CONMEBOL, Mundial) fixados nesta carreira */
  clubesAuxiliares?: Club[];
}

/**
 * Formato aceito para importação externa de elenco via JSON.
 * Suporta o formato padrão (name, position, detailedPosition, age, nationality[], contractUntil, marketValueEUR, overall)
 * e também o formato legado em português (nome, posicao, idade, atributos, etc.).
 * Não armazena nem solicita foto de jogador.
 */
export interface ExternalPlayerInput {
  // Novo formato padrão
  id?: string;
  shirtNumber?: number;
  name?: string;
  position?: PlayerPosition;
  detailedPosition?: string;
  age?: number;
  birthDate?: string;
  nationality?: string[] | string;
  contractUntil?: number;
  marketValueEUR?: number;
  overall?: number;
  // Campos opcionais / formato legado PT-BR
  nome?: string;
  idade?: number;
  dataNascimento?: string;
  posicao?: PlayerPosition;
  posicoesSecundarias?: PlayerPosition[];
  nacionalidade?: string | string[];
  pePreferido?: 'Direito' | 'Esquerdo' | 'Ambidestro';
  numeroCamisa?: number;
  ehBaseOuCoringa?: boolean;
  atributos?: {
    ataque?: number;
    defesa?: number;
    passe?: number;
    fisico?: number;
    goleiro?: number;
    moral?: number;
    energia?: number;
  };
  potencial?: number;
  valorMercado?: number;
  salarioMensal?: number;
  contratoAteAno?: number;
}

export interface ExternalSquadImportPayload {
  // Novo formato padrão
  id?: string;
  name?: string;
  shortName?: string;
  state?: string;
  division?: Division;
  reputation?: number;
  stadium?: string;
  capacity?: number;
  squadValueEUR?: number;
  logoUrl?: string;
  players?: ExternalPlayerInput[];
  // Formato legado PT-BR
  clubId?: string;
  clubSigla?: string;
  jogadores?: ExternalPlayerInput[];
}
