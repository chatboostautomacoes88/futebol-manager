import type { Club, CrestPattern } from '../types/index.ts';

interface ExternalClubSeed {
  id: string;
  nome: string;
  sigla: string;
  estado: string; // UF no Brasil ou sigla do país (ARG, URU, ESP, etc.)
  cidade: string;
  pais: string;
  confederacao: 'CONMEBOL' | 'UEFA' | 'CONCACAF' | 'AFC' | 'CAF' | 'OFC';
  corPrimaria: string;
  corSecundaria: string;
  corTerciaria?: string;
  padraoEscudo: CrestPattern;
  estadio: string;
  capacidade: number;
  reputacao: number;
  grupoPool: 'ESTADUAL' | 'COPA_BR' | 'CONMEBOL' | 'MUNDIAL';
}

function toExternalClub(seed: ExternalClubSeed): Club {
  return {
    id: seed.id,
    nome: seed.nome,
    nomeCompleto: seed.nome,
    sigla: seed.sigla,
    estado: seed.estado,
    cidade: seed.cidade,
    pais: seed.pais,
    confederacao: seed.confederacao,
    divisao: 'B',
    corPrimaria: seed.corPrimaria,
    corSecundaria: seed.corSecundaria,
    corTerciaria: seed.corTerciaria,
    padraoEscudo: seed.padraoEscudo,
    estadio: seed.estadio,
    capacidade: seed.capacidade,
    reputacao: seed.reputacao,
    orcamentoInicial: seed.reputacao * 250000,
    orcamentoAtual: seed.reputacao * 250000,
    expectativaDiretoria: 'Competir em alto nível',
    ehClubeAuxiliar: true,
    tatica: {
      formacao: seed.reputacao >= 82 ? '4-2-3-1' : seed.reputacao >= 70 ? '4-3-3' : '4-4-2',
      mentalidade: seed.reputacao >= 80 ? 'Ofensivo' : seed.reputacao >= 66 ? 'Equilibrado' : 'Retranca',
      estiloPasse: seed.reputacao >= 78 ? 'Curto' : 'Misto',
      marcacao: seed.reputacao >= 80 ? 'Pressão Alta' : 'Normal',
      titularesIds: [],
      reservasIds: [],
    },
  };
}

// =========================================================================
// 1. CLUBES LOCAIS PARA ESTADUAIS & PREENCHIMENTO DA COPA DO BRASIL (36 clubes)
// =========================================================================
const STATE_AND_LOCAL_SEEDS: ExternalClubSeed[] = [
  // SP (3)
  { id: 'ext-sp-ponte-preta', nome: 'Ponte Preta', sigla: 'PON', estado: 'SP', cidade: 'Campinas', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#111111', corSecundaria: '#FFFFFF', padraoEscudo: 'diagonal-sash', estadio: 'Moisés Lucarelli', capacidade: 19728, reputacao: 62, grupoPool: 'ESTADUAL' },
  { id: 'ext-sp-guarani', nome: 'Guarani', sigla: 'GUA', estado: 'SP', cidade: 'Campinas', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#007A3D', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Brinco de Ouro', capacidade: 29130, reputacao: 61, grupoPool: 'ESTADUAL' },
  { id: 'ext-sp-portuguesa', nome: 'Portuguesa', sigla: 'POR', estado: 'SP', cidade: 'São Paulo', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#B91C1C', corSecundaria: '#15803D', padraoEscudo: 'horizontal-hoops', estadio: 'Canindé', capacidade: 21004, reputacao: 59, grupoPool: 'ESTADUAL' },

  // RJ (3)
  { id: 'ext-rj-nova-iguacu', nome: 'Nova Iguaçu', sigla: 'NIG', estado: 'RJ', cidade: 'Nova Iguaçu', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#EA580C', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Laranjão', capacidade: 4500, reputacao: 59, grupoPool: 'ESTADUAL' },
  { id: 'ext-rj-bangu', nome: 'Bangu', sigla: 'BAN', estado: 'RJ', cidade: 'Rio de Janeiro', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Moça Bonita', capacidade: 9564, reputacao: 57, grupoPool: 'ESTADUAL' },
  { id: 'ext-rj-boavista', nome: 'Boavista-RJ', sigla: 'BOA', estado: 'RJ', cidade: 'Saquarema', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#15803D', corSecundaria: '#FFFFFF', padraoEscudo: 'halves', estadio: 'Elcyr Resende', capacidade: 4315, reputacao: 57, grupoPool: 'ESTADUAL' },

  // MG (4)
  { id: 'ext-mg-tombense', nome: 'Tombense', sigla: 'TOM', estado: 'MG', cidade: 'Tombos', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#B91C1C', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Almeidão', capacidade: 6555, reputacao: 60, grupoPool: 'ESTADUAL' },
  { id: 'ext-mg-pouso-alegre', nome: 'Pouso Alegre', sigla: 'POA', estado: 'MG', cidade: 'Pouso Alegre', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#111111', padraoEscudo: 'horizontal-hoops', estadio: 'Manduzão', capacidade: 26000, reputacao: 56, grupoPool: 'ESTADUAL' },
  { id: 'ext-mg-uberlandia', nome: 'Uberlândia', sigla: 'UBE', estado: 'MG', cidade: 'Uberlândia', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#16A34A', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Parque do Sabiá', capacidade: 53350, reputacao: 56, grupoPool: 'ESTADUAL' },
  { id: 'ext-mg-itabirito', nome: 'Itabirito', sigla: 'ITA', estado: 'MG', cidade: 'Itabirito', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#0284C7', corSecundaria: '#FACC15', padraoEscudo: 'halves', estadio: 'Independência', capacidade: 23018, reputacao: 55, grupoPool: 'ESTADUAL' },

  // RS (5)
  { id: 'ext-rs-caxias', nome: 'Caxias', sigla: 'CAX', estado: 'RS', cidade: 'Caxias do Sul', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#7F1D1D', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Centenário', capacidade: 22132, reputacao: 60, grupoPool: 'ESTADUAL' },
  { id: 'ext-rs-ypiranga', nome: 'Ypiranga-RS', sigla: 'YPI', estado: 'RS', cidade: 'Erechim', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#EAB308', corSecundaria: '#15803D', padraoEscudo: 'vertical-stripes', estadio: 'Colosso da Lagoa', capacidade: 22000, reputacao: 59, grupoPool: 'ESTADUAL' },
  { id: 'ext-rs-sao-jose', nome: 'São José-RS', sigla: 'SJO', estado: 'RS', cidade: 'Porto Alegre', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#FFFFFF', padraoEscudo: 'halves', estadio: 'Passo d\'Areia', capacidade: 10646, reputacao: 57, grupoPool: 'ESTADUAL' },
  { id: 'ext-rs-brasil-pel', nome: 'Brasil de Pelotas', sigla: 'BPE', estado: 'RS', cidade: 'Pelotas', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#111111', padraoEscudo: 'horizontal-hoops', estadio: 'Bento Freitas', capacidade: 10500, reputacao: 57, grupoPool: 'ESTADUAL' },
  { id: 'ext-rs-guarany-bage', nome: 'Guarany de Bagé', sigla: 'GBA', estado: 'RS', cidade: 'Bagé', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#991B1B', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Estrela D\'Alva', capacidade: 10000, reputacao: 54, grupoPool: 'ESTADUAL' },

  // PR (5)
  { id: 'ext-pr-londrina', nome: 'Londrina', sigla: 'LON', estado: 'PR', cidade: 'Londrina', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#0284C7', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Estádio do Café', capacidade: 30000, reputacao: 61, grupoPool: 'ESTADUAL' },
  { id: 'ext-pr-maringa', nome: 'Maringá', sigla: 'MAR', estado: 'PR', cidade: 'Maringá', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#15803D', corSecundaria: '#111111', corTerciaria: '#FFFFFF', padraoEscudo: 'tricolor', estadio: 'Willie Davids', capacidade: 16226, reputacao: 60, grupoPool: 'ESTADUAL' },
  { id: 'ext-pr-cascavel', nome: 'FC Cascavel', sigla: 'CAS', estado: 'PR', cidade: 'Cascavel', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#EAB308', corSecundaria: '#111111', padraoEscudo: 'halves', estadio: 'Olímpico Regional', capacidade: 28125, reputacao: 57, grupoPool: 'ESTADUAL' },
  { id: 'ext-pr-parana', nome: 'Paraná Clube', sigla: 'PRC', estado: 'PR', cidade: 'Curitiba', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#1D4ED8', corTerciaria: '#FFFFFF', padraoEscudo: 'tricolor', estadio: 'Vila Capanema', capacidade: 20083, reputacao: 58, grupoPool: 'ESTADUAL' },
  { id: 'ext-pr-azuriz', nome: 'Azuriz', sigla: 'AZU', estado: 'PR', cidade: 'Pato Branco', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#0369A1', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Os Pioneiros', capacidade: 4500, reputacao: 55, grupoPool: 'ESTADUAL' },

  // SC (5)
  { id: 'ext-sc-figueirense', nome: 'Figueirense', sigla: 'FIG', estado: 'SC', cidade: 'Florianópolis', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#111111', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Orlando Scarpelli', capacidade: 19584, reputacao: 61, grupoPool: 'ESTADUAL' },
  { id: 'ext-sc-brusque', nome: 'Brusque', sigla: 'BRU', estado: 'SC', cidade: 'Brusque', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#EAB308', corSecundaria: '#DC2626', padraoEscudo: 'horizontal-hoops', estadio: 'Augusto Bauer', capacidade: 5000, reputacao: 60, grupoPool: 'ESTADUAL' },
  { id: 'ext-sc-joinville', nome: 'Joinville', sigla: 'JEC', estado: 'SC', cidade: 'Joinville', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#111111', corTerciaria: '#FFFFFF', padraoEscudo: 'tricolor', estadio: 'Arena Joinville', capacidade: 22400, reputacao: 58, grupoPool: 'ESTADUAL' },
  { id: 'ext-sc-barra', nome: 'Barra-SC', sigla: 'BAR', estado: 'SC', cidade: 'Balneário Camboriú', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#0284C7', corSecundaria: '#111111', padraoEscudo: 'halves', estadio: 'Arena Barra FC', capacidade: 5500, reputacao: 56, grupoPool: 'ESTADUAL' },
  { id: 'ext-sc-marcilio', nome: 'Marcílio Dias', sigla: 'MDI', estado: 'SC', cidade: 'Itajaí', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#1D4ED8', padraoEscudo: 'vertical-stripes', estadio: 'Hercílio Luz', capacidade: 6010, reputacao: 55, grupoPool: 'ESTADUAL' },

  // GO (5)
  { id: 'ext-go-aparecidense', nome: 'Aparecidense', sigla: 'APA', estado: 'GO', cidade: 'Aparecida de Goiânia', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Annibal Batista', capacidade: 6645, reputacao: 58, grupoPool: 'ESTADUAL' },
  { id: 'ext-go-anapolis', nome: 'Anápolis', sigla: 'ANA', estado: 'GO', cidade: 'Anápolis', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#1D4ED8', corTerciaria: '#FFFFFF', padraoEscudo: 'tricolor', estadio: 'Jonas Duarte', capacidade: 14400, reputacao: 58, grupoPool: 'ESTADUAL' },
  { id: 'ext-go-crac', nome: 'CRAC', sigla: 'CRA', estado: 'GO', cidade: 'Catalão', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#0284C7', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Genervino da Fonseca', capacidade: 8500, reputacao: 55, grupoPool: 'ESTADUAL' },
  { id: 'ext-go-goianesia', nome: 'Goianésia', sigla: 'GNE', estado: 'GO', cidade: 'Goianésia', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#FACC15', padraoEscudo: 'halves', estadio: 'Valdeir José de Oliveira', capacidade: 8110, reputacao: 54, grupoPool: 'ESTADUAL' },
  { id: 'ext-go-goiatuba', nome: 'Goiatuba', sigla: 'GTB', estado: 'GO', cidade: 'Goiatuba', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#0369A1', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Divino Garcia Rosa', capacidade: 12000, reputacao: 54, grupoPool: 'ESTADUAL' },

  // Nordeste (BA/CE/PE/AL + Copa do Nordeste fillers) (4)
  { id: 'ext-ne-nautico', nome: 'Náutico', sigla: 'NAU', estado: 'PE', cidade: 'Recife', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Aflitos', capacidade: 22856, reputacao: 62, grupoPool: 'ESTADUAL' },
  { id: 'ext-ne-santa-cruz', nome: 'Santa Cruz', sigla: 'STC', estado: 'PE', cidade: 'Recife', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#111111', corTerciaria: '#FFFFFF', padraoEscudo: 'tricolor', estadio: 'Arruda', capacidade: 60044, reputacao: 60, grupoPool: 'ESTADUAL' },
  { id: 'ext-ne-csa', nome: 'CSA', sigla: 'CSA', estado: 'AL', cidade: 'Maceió', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Rei Pelé', capacidade: 17126, reputacao: 60, grupoPool: 'COPA_BR' },
  { id: 'ext-ne-abc', nome: 'ABC', sigla: 'ABC', estado: 'RN', cidade: 'Natal', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#111111', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Frasqueirão', capacidade: 15082, reputacao: 60, grupoPool: 'COPA_BR' },

  // Norte / Centro-Oeste (PA/AM/MT Copa Verde fillers) (4)
  { id: 'ext-no-manaus', nome: 'Manaus FC', sigla: 'MAN', estado: 'AM', cidade: 'Manaus', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#15803D', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Arena da Amazônia', capacidade: 44000, reputacao: 58, grupoPool: 'ESTADUAL' },
  { id: 'ext-no-aguia', nome: 'Águia de Marabá', sigla: 'AGM', estado: 'PA', cidade: 'Marabá', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#DC2626', padraoEscudo: 'halves', estadio: 'Zinho de Oliveira', capacidade: 5000, reputacao: 57, grupoPool: 'ESTADUAL' },
  { id: 'ext-no-tuna', nome: 'Tuna Luso', sigla: 'TUN', estado: 'PA', cidade: 'Belém', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#15803D', corSecundaria: '#FFFFFF', padraoEscudo: 'diagonal-sash', estadio: 'Souza', capacidade: 6000, reputacao: 56, grupoPool: 'ESTADUAL' },
  { id: 'ext-no-luverdense', nome: 'Luverdense', sigla: 'LUV', estado: 'MT', cidade: 'Lucas do Rio Verde', pais: 'Brasil', confederacao: 'CONMEBOL', corPrimaria: '#16A34A', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Passo das Emas', capacidade: 10000, reputacao: 56, grupoPool: 'ESTADUAL' },
];

// =========================================================================
// 2. CLUBES SUL-AMERICANOS AUXILIARES (52 clubes para Libertadores e Sul-Americana)
// =========================================================================
const CONMEBOL_SEEDS: ExternalClubSeed[] = [
  // Argentina (10)
  { id: 'con-arg-river', nome: 'River Plate', sigla: 'RIV', estado: 'ARG', cidade: 'Buenos Aires', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#FFFFFF', corSecundaria: '#DC2626', padraoEscudo: 'diagonal-sash', estadio: 'Mâs Monumental', capacidade: 84567, reputacao: 87, grupoPool: 'CONMEBOL' },
  { id: 'con-arg-boca', nome: 'Boca Juniors', sigla: 'BOC', estado: 'ARG', cidade: 'Buenos Aires', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#0038A8', corSecundaria: '#FACC15', padraoEscudo: 'horizontal-hoops', estadio: 'La Bombonera', capacidade: 54000, reputacao: 85, grupoPool: 'CONMEBOL' },
  { id: 'con-arg-racing', nome: 'Racing Club', sigla: 'RAC', estado: 'ARG', cidade: 'Avellaneda', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#38BDF8', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'El Cilindro', capacidade: 55000, reputacao: 83, grupoPool: 'CONMEBOL' },
  { id: 'con-arg-estudiantes', nome: 'Estudiantes', sigla: 'EST', estado: 'ARG', cidade: 'La Plata', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'UNO Jorge Luis Hirschi', capacidade: 32530, reputacao: 80, grupoPool: 'CONMEBOL' },
  { id: 'con-arg-velez', nome: 'Vélez Sarsfield', sigla: 'VEL', estado: 'ARG', cidade: 'Buenos Aires', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#FFFFFF', corSecundaria: '#1D4ED8', padraoEscudo: 'solid-border', estadio: 'José Amalfitani', capacidade: 49540, reputacao: 79, grupoPool: 'CONMEBOL' },
  { id: 'con-arg-talleres', nome: 'Talleres', sigla: 'TAL', estado: 'ARG', cidade: 'Córdoba', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#1E3A8A', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Mario Alberto Kempes', capacidade: 57000, reputacao: 78, grupoPool: 'CONMEBOL' },
  { id: 'con-arg-independiente', nome: 'Independiente', sigla: 'IND', estado: 'ARG', cidade: 'Avellaneda', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#B91C1C', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Libertadores de América', capacidade: 48069, reputacao: 77, grupoPool: 'CONMEBOL' },
  { id: 'con-arg-san-lorenzo', nome: 'San Lorenzo', sigla: 'SLO', estado: 'ARG', cidade: 'Buenos Aires', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#1E3A8A', corSecundaria: '#DC2626', padraoEscudo: 'vertical-stripes', estadio: 'Nuevo Gasómetro', capacidade: 47964, reputacao: 76, grupoPool: 'CONMEBOL' },
  { id: 'con-arg-lanus', nome: 'Lanús', sigla: 'LAN', estado: 'ARG', cidade: 'Lanús', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#7F1D1D', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'La Fortaleza', capacidade: 47027, reputacao: 76, grupoPool: 'CONMEBOL' },
  { id: 'con-arg-rosario', nome: 'Rosario Central', sigla: 'ROS', estado: 'ARG', cidade: 'Rosário', pais: 'Argentina', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#FACC15', padraoEscudo: 'vertical-stripes', estadio: 'Gigante de Arroyito', capacidade: 46955, reputacao: 75, grupoPool: 'CONMEBOL' },

  // Uruguai (6)
  { id: 'con-uru-penarol', nome: 'Peñarol', sigla: 'PEN', estado: 'URU', cidade: 'Montevidéu', pais: 'Uruguai', confederacao: 'CONMEBOL', corPrimaria: '#FACC15', corSecundaria: '#111111', padraoEscudo: 'vertical-stripes', estadio: 'Campeón del Siglo', capacidade: 40700, reputacao: 81, grupoPool: 'CONMEBOL' },
  { id: 'con-uru-nacional', nome: 'Nacional-URU', sigla: 'NAC', estado: 'URU', cidade: 'Montevidéu', pais: 'Uruguai', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#DC2626', corTerciaria: '#FFFFFF', padraoEscudo: 'tricolor', estadio: 'Gran Parque Central', capacidade: 34000, reputacao: 80, grupoPool: 'CONMEBOL' },
  { id: 'con-uru-defensor', nome: 'Defensor Sporting', sigla: 'DEF', estado: 'URU', cidade: 'Montevidéu', pais: 'Uruguai', confederacao: 'CONMEBOL', corPrimaria: '#6D28D9', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Luis Franzini', capacidade: 16000, reputacao: 72, grupoPool: 'CONMEBOL' },
  { id: 'con-uru-liverpool', nome: 'Liverpool-URU', sigla: 'LIV', estado: 'URU', cidade: 'Montevidéu', pais: 'Uruguai', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#111111', padraoEscudo: 'vertical-stripes', estadio: 'Belvedere', capacidade: 8500, reputacao: 71, grupoPool: 'CONMEBOL' },
  { id: 'con-uru-danubio', nome: 'Danubio', sigla: 'DAN', estado: 'URU', cidade: 'Montevidéu', pais: 'Uruguai', confederacao: 'CONMEBOL', corPrimaria: '#FFFFFF', corSecundaria: '#111111', padraoEscudo: 'diagonal-sash', estadio: 'Jardines del Hipódromo', capacidade: 18000, reputacao: 70, grupoPool: 'CONMEBOL' },
  { id: 'con-uru-cerro-largo', nome: 'Cerro Largo', sigla: 'CLA', estado: 'URU', cidade: 'Melo', pais: 'Uruguai', confederacao: 'CONMEBOL', corPrimaria: '#0284C7', corSecundaria: '#FFFFFF', padraoEscudo: 'halves', estadio: 'Ubilla', capacidade: 9000, reputacao: 68, grupoPool: 'CONMEBOL' },

  // Colômbia (7)
  { id: 'con-col-atl-nacional', nome: 'Atlético Nacional', sigla: 'ATN', estado: 'COL', cidade: 'Medellín', pais: 'Colômbia', confederacao: 'CONMEBOL', corPrimaria: '#15803D', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Atanasio Girardot', capacidade: 44739, reputacao: 80, grupoPool: 'CONMEBOL' },
  { id: 'con-col-millonarios', nome: 'Millonarios', sigla: 'MIL', estado: 'COL', cidade: 'Bogotá', pais: 'Colômbia', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'El Campín', capacidade: 36343, reputacao: 78, grupoPool: 'CONMEBOL' },
  { id: 'con-col-junior', nome: 'Junior Barranquilla', sigla: 'JUN', estado: 'COL', cidade: 'Barranquilla', pais: 'Colômbia', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', corTerciaria: '#1D4ED8', padraoEscudo: 'vertical-stripes', estadio: 'Metropolitano Roberto Meléndez', capacidade: 46692, reputacao: 77, grupoPool: 'CONMEBOL' },
  { id: 'con-col-america-cali', nome: 'América de Cali', sigla: 'AMC', estado: 'COL', cidade: 'Cáli', pais: 'Colômbia', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Pascual Guerrero', capacidade: 37899, reputacao: 76, grupoPool: 'CONMEBOL' },
  { id: 'con-col-dim', nome: 'Ind. Medellín', sigla: 'DIM', estado: 'COL', cidade: 'Medellín', pais: 'Colômbia', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#1E3A8A', padraoEscudo: 'halves', estadio: 'Atanasio Girardot', capacidade: 44739, reputacao: 75, grupoPool: 'CONMEBOL' },
  { id: 'con-col-santa-fe', nome: 'Ind. Santa Fe', sigla: 'SFE', estado: 'COL', cidade: 'Bogotá', pais: 'Colômbia', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'El Campín', capacidade: 36343, reputacao: 74, grupoPool: 'CONMEBOL' },
  { id: 'con-col-tolima', nome: 'Deportes Tolima', sigla: 'TOL', estado: 'COL', cidade: 'Ibagué', pais: 'Colômbia', confederacao: 'CONMEBOL', corPrimaria: '#7F1D1D', corSecundaria: '#FACC15', padraoEscudo: 'horizontal-hoops', estadio: 'Manuel Murillo Toro', capacidade: 28100, reputacao: 73, grupoPool: 'CONMEBOL' },

  // Equador (6)
  { id: 'con-ecu-idv', nome: 'Ind. del Valle', sigla: 'IDV', estado: 'ECU', cidade: 'Quito', pais: 'Equador', confederacao: 'CONMEBOL', corPrimaria: '#1E3A8A', corSecundaria: '#111111', padraoEscudo: 'vertical-stripes', estadio: 'Banco Guayaquil', capacidade: 12000, reputacao: 81, grupoPool: 'CONMEBOL' },
  { id: 'con-ecu-ldu', nome: 'LDU Quito', sigla: 'LDU', estado: 'ECU', cidade: 'Quito', pais: 'Equador', confederacao: 'CONMEBOL', corPrimaria: '#FFFFFF', corSecundaria: '#1D4ED8', corTerciaria: '#DC2626', padraoEscudo: 'solid-border', estadio: 'Rodrigo Paz Delgado', capacidade: 41575, reputacao: 80, grupoPool: 'CONMEBOL' },
  { id: 'con-ecu-barcelona', nome: 'Barcelona SC', sigla: 'BSC', estado: 'ECU', cidade: 'Guayaquil', pais: 'Equador', confederacao: 'CONMEBOL', corPrimaria: '#FACC15', corSecundaria: '#111111', padraoEscudo: 'solid-border', estadio: 'Monumental Isidro Romero', capacidade: 59283, reputacao: 77, grupoPool: 'CONMEBOL' },
  { id: 'con-ecu-emelec', nome: 'Emelec', sigla: 'EME', estado: 'ECU', cidade: 'Guayaquil', pais: 'Equador', confederacao: 'CONMEBOL', corPrimaria: '#0284C7', corSecundaria: '#E2E8F0', padraoEscudo: 'diagonal-sash', estadio: 'George Capwell', capacidade: 40000, reputacao: 74, grupoPool: 'CONMEBOL' },
  { id: 'con-ecu-ucatolica', nome: 'U. Católica-ECU', sigla: 'UCE', estado: 'ECU', cidade: 'Quito', pais: 'Equador', confederacao: 'CONMEBOL', corPrimaria: '#0284C7', corSecundaria: '#FFFFFF', padraoEscudo: 'halves', estadio: 'Olímpico Atahualpa', capacidade: 35742, reputacao: 72, grupoPool: 'CONMEBOL' },
  { id: 'con-ecu-aucas', nome: 'Aucas', sigla: 'AUC', estado: 'ECU', cidade: 'Quito', pais: 'Equador', confederacao: 'CONMEBOL', corPrimaria: '#EAB308', corSecundaria: '#DC2626', padraoEscudo: 'halves', estadio: 'Gonzalo Pozo Ripalda', capacidade: 21689, reputacao: 70, grupoPool: 'CONMEBOL' },

  // Chile (6)
  { id: 'con-chi-colo-colo', nome: 'Colo-Colo', sigla: 'COL', estado: 'CHI', cidade: 'Santiago', pais: 'Chile', confederacao: 'CONMEBOL', corPrimaria: '#FFFFFF', corSecundaria: '#111111', padraoEscudo: 'solid-border', estadio: 'Monumental David Arellano', capacidade: 47347, reputacao: 79, grupoPool: 'CONMEBOL' },
  { id: 'con-chi-uchile', nome: 'Universidad de Chile', sigla: 'UCH', estado: 'CHI', cidade: 'Santiago', pais: 'Chile', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#DC2626', padraoEscudo: 'solid-border', estadio: 'Estadio Nacional', capacidade: 48665, reputacao: 77, grupoPool: 'CONMEBOL' },
  { id: 'con-chi-ucatolica', nome: 'Universidad Católica', sigla: 'UCA', estado: 'CHI', cidade: 'Santiago', pais: 'Chile', confederacao: 'CONMEBOL', corPrimaria: '#FFFFFF', corSecundaria: '#1D4ED8', padraoEscudo: 'horizontal-hoops', estadio: 'San Carlos de Apoquindo', capacidade: 20000, reputacao: 76, grupoPool: 'CONMEBOL' },
  { id: 'con-chi-palestino', nome: 'Palestino', sigla: 'PLT', estado: 'CHI', cidade: 'Santiago', pais: 'Chile', confederacao: 'CONMEBOL', corPrimaria: '#15803D', corSecundaria: '#DC2626', corTerciaria: '#111111', padraoEscudo: 'tricolor', estadio: 'La Cisterna', capacidade: 12000, reputacao: 72, grupoPool: 'CONMEBOL' },
  { id: 'con-chi-huachipato', nome: 'Huachipato', sigla: 'HUA', estado: 'CHI', cidade: 'Talcahuano', pais: 'Chile', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#111111', padraoEscudo: 'vertical-stripes', estadio: 'Estadio CAP', capacidade: 10500, reputacao: 71, grupoPool: 'CONMEBOL' },
  { id: 'con-chi-coquimbo', nome: 'Coquimbo Unido', sigla: 'COQ', estado: 'CHI', cidade: 'Coquimbo', pais: 'Chile', confederacao: 'CONMEBOL', corPrimaria: '#FACC15', corSecundaria: '#111111', padraoEscudo: 'halves', estadio: 'Francisco Sánchez Rumoroso', capacidade: 18750, reputacao: 69, grupoPool: 'CONMEBOL' },

  // Paraguai (6)
  { id: 'con-par-olimpia', nome: 'Olimpia', sigla: 'OLI', estado: 'PAR', cidade: 'Assunção', pais: 'Paraguai', confederacao: 'CONMEBOL', corPrimaria: '#FFFFFF', corSecundaria: '#111111', padraoEscudo: 'horizontal-hoops', estadio: 'Defensores del Chaco', capacidade: 42354, reputacao: 79, grupoPool: 'CONMEBOL' },
  { id: 'con-par-cerro', nome: 'Cerro Porteño', sigla: 'CER', estado: 'PAR', cidade: 'Assunção', pais: 'Paraguai', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#1E3A8A', padraoEscudo: 'vertical-stripes', estadio: 'La Nueva Olla', capacidade: 45000, reputacao: 78, grupoPool: 'CONMEBOL' },
  { id: 'con-par-libertad', nome: 'Libertad', sigla: 'LIB', estado: 'PAR', cidade: 'Assunção', pais: 'Paraguai', confederacao: 'CONMEBOL', corPrimaria: '#111111', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'La Huerta', capacidade: 14000, reputacao: 76, grupoPool: 'CONMEBOL' },
  { id: 'con-par-guarani', nome: 'Guaraní-PAR', sigla: 'GUP', estado: 'PAR', cidade: 'Assunção', pais: 'Paraguai', confederacao: 'CONMEBOL', corPrimaria: '#FACC15', corSecundaria: '#111111', padraoEscudo: 'vertical-stripes', estadio: 'Rogelio Livieres', capacidade: 8000, reputacao: 72, grupoPool: 'CONMEBOL' },
  { id: 'con-par-nacional', nome: 'Nacional-PAR', sigla: 'NAP', estado: 'PAR', cidade: 'Assunção', pais: 'Paraguai', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#1D4ED8', corTerciaria: '#FFFFFF', padraoEscudo: 'tricolor', estadio: 'Arsenio Erico', capacidade: 7000, reputacao: 70, grupoPool: 'CONMEBOL' },
  { id: 'con-par-luqueno', nome: 'Sportivo Luqueño', sigla: 'LUQ', estado: 'PAR', cidade: 'Luque', pais: 'Paraguai', confederacao: 'CONMEBOL', corPrimaria: '#1D4ED8', corSecundaria: '#FACC15', padraoEscudo: 'horizontal-hoops', estadio: 'Feliciano Cáceres', capacidade: 26974, reputacao: 69, grupoPool: 'CONMEBOL' },

  // Peru (4)
  { id: 'con-per-universitario', nome: 'Universitario', sigla: 'UNI', estado: 'PER', cidade: 'Lima', pais: 'Peru', confederacao: 'CONMEBOL', corPrimaria: '#FEF3C7', corSecundaria: '#7F1D1D', padraoEscudo: 'solid-border', estadio: 'Estadio Monumental U', capacidade: 80093, reputacao: 75, grupoPool: 'CONMEBOL' },
  { id: 'con-per-alianza', nome: 'Alianza Lima', sigla: 'ALI', estado: 'PER', cidade: 'Lima', pais: 'Peru', confederacao: 'CONMEBOL', corPrimaria: '#1E3A8A', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Alejandro Villanueva', capacidade: 33938, reputacao: 74, grupoPool: 'CONMEBOL' },
  { id: 'con-per-cristal', nome: 'Sporting Cristal', sigla: 'SCR', estado: 'PER', cidade: 'Lima', pais: 'Peru', confederacao: 'CONMEBOL', corPrimaria: '#0EA5E9', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Alberto Gallardo', capacidade: 11600, reputacao: 74, grupoPool: 'CONMEBOL' },
  { id: 'con-per-melgar', nome: 'Melgar', sigla: 'MEL', estado: 'PER', cidade: 'Arequipa', pais: 'Peru', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#111111', padraoEscudo: 'halves', estadio: 'Virgen de Chapi', capacidade: 40370, reputacao: 72, grupoPool: 'CONMEBOL' },

  // Bolívia (4)
  { id: 'con-bol-bolivar', nome: 'Bolívar', sigla: 'BOL', estado: 'BOL', cidade: 'La Paz', pais: 'Bolívia', confederacao: 'CONMEBOL', corPrimaria: '#38BDF8', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Hernando Siles', capacidade: 41143, reputacao: 75, grupoPool: 'CONMEBOL' },
  { id: 'con-bol-strongest', nome: 'The Strongest', sigla: 'STR', estado: 'BOL', cidade: 'La Paz', pais: 'Bolívia', confederacao: 'CONMEBOL', corPrimaria: '#FACC15', corSecundaria: '#111111', padraoEscudo: 'vertical-stripes', estadio: 'Hernando Siles', capacidade: 41143, reputacao: 73, grupoPool: 'CONMEBOL' },
  { id: 'con-bol-always-ready', nome: 'Always Ready', sigla: 'ALW', estado: 'BOL', cidade: 'El Alto', pais: 'Bolívia', confederacao: 'CONMEBOL', corPrimaria: '#FFFFFF', corSecundaria: '#DC2626', padraoEscudo: 'diagonal-sash', estadio: 'Villa Ingenio', capacidade: 22000, reputacao: 69, grupoPool: 'CONMEBOL' },
  { id: 'con-bol-blooming', nome: 'Blooming', sigla: 'BLO', estado: 'BOL', cidade: 'Santa Cruz', pais: 'Bolívia', confederacao: 'CONMEBOL', corPrimaria: '#0284C7', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Tahuichi Aguilera', capacidade: 38000, reputacao: 68, grupoPool: 'CONMEBOL' },

  // Venezuela (4)
  { id: 'con-ven-tachira', nome: 'Deportivo Táchira', sigla: 'TAC', estado: 'VEN', cidade: 'San Cristóbal', pais: 'Venezuela', confederacao: 'CONMEBOL', corPrimaria: '#FACC15', corSecundaria: '#111111', padraoEscudo: 'vertical-stripes', estadio: 'Pueblo Nuevo', capacidade: 38755, reputacao: 71, grupoPool: 'CONMEBOL' },
  { id: 'con-ven-caracas', nome: 'Caracas FC', sigla: 'CAR', estado: 'VEN', cidade: 'Caracas', pais: 'Venezuela', confederacao: 'CONMEBOL', corPrimaria: '#DC2626', corSecundaria: '#111111', padraoEscudo: 'solid-border', estadio: 'Olímpico UCV', capacidade: 24900, reputacao: 70, grupoPool: 'CONMEBOL' },
  { id: 'con-ven-carabobo', nome: 'Carabobo', sigla: 'CRB', estado: 'VEN', cidade: 'Valencia', pais: 'Venezuela', confederacao: 'CONMEBOL', corPrimaria: '#7F1D1D', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Misael Delgado', capacidade: 10400, reputacao: 68, grupoPool: 'CONMEBOL' },
  { id: 'con-ven-metropolitanos', nome: 'Metropolitanos', sigla: 'MET', estado: 'VEN', cidade: 'Caracas', pais: 'Venezuela', confederacao: 'CONMEBOL', corPrimaria: '#6D28D9', corSecundaria: '#FFFFFF', padraoEscudo: 'halves', estadio: 'Olímpico UCV', capacidade: 24900, reputacao: 67, grupoPool: 'CONMEBOL' },
];

// =========================================================================
// 3. CLUBES DE OUTRAS CONFEDERAÇÕES PARA O MUNDIAL DE CLUBES (12 clubes)
// =========================================================================
const WORLD_SEEDS: ExternalClubSeed[] = [
  // UEFA (4)
  { id: 'wld-uefa-real-madrid', nome: 'Real Madrid', sigla: 'RMA', estado: 'ESP', cidade: 'Madri', pais: 'Espanha', confederacao: 'UEFA', corPrimaria: '#FFFFFF', corSecundaria: '#FACC15', padraoEscudo: 'solid-border', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 95, grupoPool: 'MUNDIAL' },
  { id: 'wld-uefa-man-city', nome: 'Manchester City', sigla: 'MCI', estado: 'ING', cidade: 'Manchester', pais: 'Inglaterra', confederacao: 'UEFA', corPrimaria: '#38BDF8', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 94, grupoPool: 'MUNDIAL' },
  { id: 'wld-uefa-bayern', nome: 'Bayern de Munique', sigla: 'BAY', estado: 'ALE', cidade: 'Munique', pais: 'Alemanha', confederacao: 'UEFA', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', padraoEscudo: 'halves', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 93, grupoPool: 'MUNDIAL' },
  { id: 'wld-uefa-psg', nome: 'Paris Saint-Germain', sigla: 'PSG', estado: 'FRA', cidade: 'Paris', pais: 'França', confederacao: 'UEFA', corPrimaria: '#1E3A8A', corSecundaria: '#DC2626', padraoEscudo: 'vertical-stripes', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 92, grupoPool: 'MUNDIAL' },

  // CONCACAF (2)
  { id: 'wld-concacaf-america', nome: 'Club América-MEX', sigla: 'AME', estado: 'MEX', cidade: 'Cidade do México', pais: 'México', confederacao: 'CONCACAF', corPrimaria: '#FACC15', corSecundaria: '#1E3A8A', padraoEscudo: 'solid-border', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 80, grupoPool: 'MUNDIAL' },
  { id: 'wld-concacaf-monterrey', nome: 'Monterrey', sigla: 'MTY', estado: 'MEX', cidade: 'Monterrey', pais: 'México', confederacao: 'CONCACAF', corPrimaria: '#1E3A8A', corSecundaria: '#FFFFFF', padraoEscudo: 'vertical-stripes', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 79, grupoPool: 'MUNDIAL' },

  // AFC (2)
  { id: 'wld-afc-al-hilal', nome: 'Al-Hilal', sigla: 'HIL', estado: 'KSA', cidade: 'Riade', pais: 'Arábia Saudita', confederacao: 'AFC', corPrimaria: '#1D4ED8', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 83, grupoPool: 'MUNDIAL' },
  { id: 'wld-afc-urawa', nome: 'Urawa Red Diamonds', sigla: 'URA', estado: 'JPN', cidade: 'Saitama', pais: 'Japão', confederacao: 'AFC', corPrimaria: '#DC2626', corSecundaria: '#111111', padraoEscudo: 'halves', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 76, grupoPool: 'MUNDIAL' },

  // CAF (2)
  { id: 'wld-caf-al-ahly', nome: 'Al Ahly', sigla: 'AHL', estado: 'EGY', cidade: 'Cairo', pais: 'Egito', confederacao: 'CAF', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 80, grupoPool: 'MUNDIAL' },
  { id: 'wld-caf-sundowns', nome: 'Mamelodi Sundowns', sigla: 'SUN', estado: 'RSA', cidade: 'Pretória', pais: 'África do Sul', confederacao: 'CAF', corPrimaria: '#FACC15', corSecundaria: '#15803D', padraoEscudo: 'halves', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 76, grupoPool: 'MUNDIAL' },

  // OFC (2)
  { id: 'wld-ofc-auckland', nome: 'Auckland City', sigla: 'AUC', estado: 'NZL', cidade: 'Auckland', pais: 'Nova Zelândia', confederacao: 'OFC', corPrimaria: '#1E3A8A', corSecundaria: '#FFFFFF', padraoEscudo: 'solid-border', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 66, grupoPool: 'MUNDIAL' },
  { id: 'wld-concacaf-inter-miami', nome: 'Inter Miami', sigla: 'MIA', estado: 'EUA', cidade: 'Miami', pais: 'Estados Unidos', confederacao: 'CONCACAF', corPrimaria: '#F472B6', corSecundaria: '#111111', padraoEscudo: 'solid-border', estadio: 'Estádio Lusail (Neutro)', capacidade: 80000, reputacao: 81, grupoPool: 'MUNDIAL' },
];

export const EXTERNAL_STATE_CLUBS: Club[] = STATE_AND_LOCAL_SEEDS.map(toExternalClub);
export const CONMEBOL_CLUBS: Club[] = CONMEBOL_SEEDS.map(toExternalClub);
export const WORLD_CLUBS: Club[] = WORLD_SEEDS.map(toExternalClub);

export const ALL_EXTERNAL_CLUBS: Club[] = [
  ...EXTERNAL_STATE_CLUBS,
  ...CONMEBOL_CLUBS,
  ...WORLD_CLUBS,
];

export const EXTERNAL_CLUB_MAP: Map<string, Club> = new Map(
  ALL_EXTERNAL_CLUBS.map((c) => [c.id, c])
);
