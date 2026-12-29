/**
 * Mapa padrão de escudos oficiais (CDN ESPN verificado) para os clubes das Séries A e B.
 * Funciona como base imediata (inclusive na landing page antes do login) e é sempre
 * sobrescrito caso o Admin publique escudos customizados na Base Oficial do Supabase.
 */
export const DEFAULT_CLUB_LOGOS: Record<string, string> = {
  // ===================== SÉRIE A =====================
  flamengo: 'https://a.espncdn.com/i/teamlogos/soccer/500/819.png',
  palmeiras: 'https://a.espncdn.com/i/teamlogos/soccer/500/2029.png',
  botafogo: 'https://a.espncdn.com/i/teamlogos/soccer/500/6086.png',
  'atletico-mg': 'https://a.espncdn.com/i/teamlogos/soccer/500/7632.png',
  internacional: 'https://a.espncdn.com/i/teamlogos/soccer/500/1936.png',
  'sao-paulo': 'https://a.espncdn.com/i/teamlogos/soccer/500/2026.png',
  corinthians: 'https://a.espncdn.com/i/teamlogos/soccer/500/874.png',
  fortaleza: 'https://a.espncdn.com/i/teamlogos/soccer/500/6272.png',
  bahia: 'https://a.espncdn.com/i/teamlogos/soccer/500/9967.png',
  cruzeiro: 'https://a.espncdn.com/i/teamlogos/soccer/500/2022.png',
  fluminense: 'https://a.espncdn.com/i/teamlogos/soccer/500/3445.png',
  gremio: 'https://a.espncdn.com/i/teamlogos/soccer/500/6273.png',
  vasco: 'https://a.espncdn.com/i/teamlogos/soccer/500/3454.png',
  santos: 'https://a.espncdn.com/i/teamlogos/soccer/500/2674.png',
  'rb-bragantino': 'https://a.espncdn.com/i/teamlogos/soccer/500/6079.png',
  vitoria: 'https://a.espncdn.com/i/teamlogos/soccer/500/3457.png',
  juventude: 'https://a.espncdn.com/i/teamlogos/soccer/500/6270.png',
  sport: 'https://a.espncdn.com/i/teamlogos/soccer/500/7635.png',
  ceara: 'https://a.espncdn.com/i/teamlogos/soccer/500/9969.png',
  mirassol: 'https://a.espncdn.com/i/teamlogos/soccer/500/9169.png',

  // ===================== SÉRIE B =====================
  'athletico-pr': 'https://a.espncdn.com/i/teamlogos/soccer/500/3458.png',
  coritiba: 'https://a.espncdn.com/i/teamlogos/soccer/500/3456.png',
  criciuma: 'https://a.espncdn.com/i/teamlogos/soccer/500/9971.png',
  cuiaba: 'https://a.espncdn.com/i/teamlogos/soccer/500/17313.png',
  'atletico-go': 'https://a.espncdn.com/i/teamlogos/soccer/500/10357.png',
  goias: 'https://a.espncdn.com/i/teamlogos/soccer/500/3395.png',
  'america-mg': 'https://a.espncdn.com/i/teamlogos/soccer/500/6154.png',
  novorizontino: 'https://a.espncdn.com/i/teamlogos/soccer/500/18127.png',
  'vila-nova': 'https://a.espncdn.com/i/teamlogos/soccer/500/9973.png',
  avai: 'https://a.espncdn.com/i/teamlogos/soccer/500/9966.png',
  'operario-pr': 'https://a.espncdn.com/i/teamlogos/soccer/500/18187.png',
  crb: 'https://a.espncdn.com/i/teamlogos/soccer/500/9970.png',
  chapecoense: 'https://a.espncdn.com/i/teamlogos/soccer/500/9318.png',
  remo: 'https://a.espncdn.com/i/teamlogos/soccer/500/4936.png',
  'botafogo-sp': 'https://a.espncdn.com/i/teamlogos/soccer/500/10281.png',
  'athletic-mg': 'https://a.espncdn.com/i/teamlogos/soccer/500/20851.png',
};
