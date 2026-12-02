import type {
  Empresa,
  Cliente,
  Equipamento,
  FolhaServico,
  Proposta,
  PecaCatalogo,
  PedidoPeca,
  GuiaEnvio,
  Contrato,
  Tarefa,
  VisitaCliente,
  ConfiguracaoOficina,
  StatusFolhaServico,
  UserProfile,
  AutomacaoItem,
  KitManutencao
} from '../types';
import { USERS } from '../types';
import { syncPushToCloud, syncPushItemToServer, syncDeleteItemOnServer } from './pocketbaseSync';
import { safeLocalStorageSet, optimizeLocalStorageQuota } from '../utils/storageUtils';
import { getCollectionRaw, setCollectionCache, hydrateAllFromIndexedDB } from '../utils/kvStorage';
import { sanitizeFolhaServico } from '../utils/validationUtils';
import { sanitizeObjectDeep } from '../utils/textEncoding';

export { getCollectionRaw, setCollectionCache, hydrateAllFromIndexedDB };

const STORAGE_KEYS = {
  EMPRESAS: 'oficina_hp_empresas',
  CLIENTES: 'oficina_hp_clientes',
  EQUIPAMENTOS: 'oficina_hp_equipamentos',
  FOLHAS_SERVICO: 'oficina_hp_folhas_servico',
  PROPOSTAS: 'oficina_hp_propostas',
  PECAS_CATALOGO: 'oficina_hp_pecas_catalogo',
  PEDIDOS_PECAS: 'oficina_hp_pedidos_pecas',
  GUIAS_ENVIO: 'oficina_hp_guias_envio',
  CONTRATOS: 'oficina_hp_contratos',
  TAREFAS: 'oficina_hp_tarefas',
  VISITAS: 'oficina_hp_visitas',
  VISITAS_CLIENTE: 'oficina_hp_visitas',
  UTILIZADORES: 'oficina_hp_utilizadores',
  CONVITES: 'oficina_hp_convites',
  AUTOMACOES: 'oficina_hp_automacoes',
  CONFIGURACAO: 'oficina_hp_configuracao',
  KITS_MANUTENCAO: 'oficina_hp_kits_manutencao',
};

const DEFAULT_CONFIG: ConfiguracaoOficina = {
  nome: 'Oficina HP - Soluções Mecânicas & Frotas',
  nif: '509 888 777',
  morada: 'Zona Industrial Lote 14, Pavilhão B',
  codigoPostal: '4700-000',
  localidade: 'Braga, Portugal',
  telefone: '+351 253 100 200',
  email: 'geral@oficinahp.pt',
  website: 'www.oficinahp.pt',
  iban: 'PT50 0033 0000 1234 5678 9012 3',
  valorHoraPadrao: 38.5,
  ivaPadrao: 23,
  pocketbaseUrl: 'https://oficina-hp-pocketbase.l1mamt.easypanel.host',
  ollamaUrl: 'https://oficina-hp-ollama.l1mamt.easypanel.host',
  ollamaModel: 'minicpm-v',
  emailEmissor: 'oficinahpapp@gmail.com',
  emailAppPassword: '',
  emailDestinatarioPlaneamento: 'hugo@grau-maquinaria.com',
  emailPlaneamentoAtivo: true,
  appPublicUrl: ''
};

const INITIAL_EMPRESAS: Empresa[] = [
  {
    id: 'E001',
    nome: 'PREZERO PORTUGAL, S.A.',
    nif: '501234567',
    moradaSede: 'Rua da Lionesa, 446, Edifício G39 - 4465-671  Leça do Balio',
    telefone: '229 000 000',
    email: 'contacto@prezero.pt',
    estaleiros: [
      { id: 'est_braganca', nome: 'Ecocentro de Bragança', morada: 'Quinta do Lima, Vale D´Álvaro 5300-067 Bragança' },
      { id: 'est_maia', nome: 'Prezero Maia', morada: 'ZI Maia - Armazém 36 Setor II, R. de Rafael Baptista Rodrigues, 4475-150 Gemunde (Maia)' }
    ]
  },
  {
    id: 'E009',
    nome: 'MUNICIPIO PORTO',
    nif: '501306099',
    moradaSede: 'PC GEN HUMBERTO DELGADO , 4049-001 PORTO',
    telefone: '222 000 000',
    email: 'geral@cm-porto.pt',
    estaleiros: [
      { id: 'est_porto_oficinas', nome: 'OFICINAS', morada: 'R. Acácio Lino 69, Porto' },
      { id: 'est_porto_prado', nome: 'Cemitério Prado Repouso', morada: 'Largo do Padre Baltasar Guedes, 4300-059 Porto' },
      { id: 'est_porto_parque', nome: 'Parque da Cidade', morada: 'Parque da Cidade, 4100 Porto' }
    ]
  },
  {
    id: 'E005',
    nome: 'MUNICIPIO DE COIMBRA',
    nif: '506415082',
    moradaSede: 'Praça 8 de Maio, 3000-300 Coimbra',
    telefone: '239 857 500',
    email: 'geral@cm-coimbra.pt',
    estaleiros: [
      { id: 'est_coimbra_oficinas', nome: 'Oficinas Mecânicas - CM COIMBRA', morada: 'Rua da Liberdade, Carvalhais de Baixo, 3040-658 Assafarge' }
    ]
  }
];

const INITIAL_CLIENTES: Cliente[] = [
  {
    id: 'cli_001',
    nome: 'Gestão de Frotas Porto',
    telemovel: '912 345 678',
    email: 'frotas@cm-porto.pt',
    empresaId: 'E009',
    cargo: 'Diretor de Frotas'
  },
  {
    id: 'cli_002',
    nome: 'Responsável Técnico Prezero',
    telemovel: '934 567 890',
    email: 'tecnico@prezero.pt',
    empresaId: 'E001',
    cargo: 'Gestor de Manutenção'
  },
  {
    id: 'cli_003',
    nome: 'Oficina Municipal Coimbra',
    telemovel: '965 432 100',
    email: 'oficinas@cm-coimbra.pt',
    empresaId: 'E005',
    cargo: 'Chefe de Oficina'
  }
];

const INITIAL_EQUIPAMENTOS: Equipamento[] = [
  {
    id: 'eq_004',
    matricula: '44-HP-77',
    marca: 'Toyota',
    modelo: 'Hilux 2.4 D-4D 4x4',
    nSerie: 'MROFX22G901004921',
    ano: 2023,
    tipo: 'Pick-Up Todo-o-Terreno',
    kmsAtuais: 32400,
    horasAtuais: 890,
    empresaId: 'emp_003',
    notas: 'Revisão periódica agendada.'
  }
];

const INITIAL_PECAS: PecaCatalogo[] = [
  {
    id: 'pec_001',
    referencia: 'FIL-OLE-01',
    designacao: 'Filtro de Óleo Heavy Duty HU947',
    marca: 'MANN-FILTER',
    modelo: 'Actros / FH',
    fornecedor: 'Auto Peças Portugal',
    preco: 24.9,
    precoVenda: 24.9,
    taxaIva: 23,
    stockAtual: 18,
    stockMinimo: 5,
    localizacaoArmazem: 'Prateleira A-02'
  },
  {
    id: 'pec_002',
    referencia: 'OLE-10W40-S',
    designacao: 'Óleo Motor 10W40 Sintético (Litro)',
    marca: 'Castrol',
    modelo: 'Vecton Long Drain',
    fornecedor: 'Lubrificantes do Norte',
    preco: 9.5,
    precoVenda: 9.5,
    taxaIva: 23,
    stockAtual: 240,
    stockMinimo: 50,
    localizacaoArmazem: 'Depósito B-01'
  },
  {
    id: 'pec_003',
    referencia: 'PAST-FR-MERC',
    designacao: 'Jogo Pastilhas Travão Frente HD',
    marca: 'Brembo',
    modelo: 'Mercedes Actros',
    fornecedor: 'Brembo Ibérica',
    preco: 128.0,
    precoVenda: 128.0,
    taxaIva: 23,
    stockAtual: 6,
    stockMinimo: 2,
    localizacaoArmazem: 'Prateleira C-04'
  },
  {
    id: 'pec_004',
    referencia: 'RET-HID-CAT',
    designacao: 'Kit Vedantes Pistão Hidráulico',
    marca: 'Caterpillar OEM',
    modelo: '320 GC / 330',
    fornecedor: 'Barloworld STET',
    preco: 260.0,
    precoVenda: 260.0,
    taxaIva: 23,
    stockAtual: 2,
    stockMinimo: 1,
    localizacaoArmazem: 'Prateleira D-01'
  },
  {
    id: 'pec_005',
    referencia: 'CORR-ALT-02',
    designacao: 'Correia de Acessórios Alternador Poly-V',
    marca: 'Continental',
    modelo: '6PK1750',
    fornecedor: 'Auto Peças Portugal',
    preco: 36.5,
    precoVenda: 36.5,
    taxaIva: 23,
    stockAtual: 12,
    stockMinimo: 3,
    localizacaoArmazem: 'Prateleira A-05'
  }
];

export const INITIAL_KITS_MANUTENCAO: KitManutencao[] = [
  {
    id: 'kit_500h_geral',
    codigo: 'KIT-500H',
    nome: 'Kit Revisão 500 Horas',
    descricao: 'Revisão periódica de 500 horas com substituição de filtros de motor, combustível e lubrificação.',
    marcaModelo: 'Geral',
    horasIntervalo: 500,
    kmsIntervalo: 15000,
    pecas: [
      { id: 'kp_1', referencia: 'FL-OIL-01', designacao: 'Filtro de Óleo do Motor', qtd: 1 },
      { id: 'kp_2', referencia: 'FL-COMB-01', designacao: 'Filtro de Combustível Principal', qtd: 1 },
      { id: 'kp_3', referencia: 'FL-DEC-01', designacao: 'Pré-filtro Combustível / Decantador', qtd: 1 },
      { id: 'kp_4', referencia: 'FL-AR-01', designacao: 'Filtro de Ar Motor (Primário)', qtd: 1 },
      { id: 'kp_5', referencia: 'LUB-15W40', designacao: 'Óleo Motor 15W-40 HD (Litros)', qtd: 20 },
      { id: 'kp_6', referencia: 'ANILHA-CARTER', designacao: 'Anilha de Cobre do Bujão Carter', qtd: 1 }
    ],
    servicos: [
      { id: 'ks_1', descricao: 'Esvaziar óleo motor, substituir anilha de carter e filtro de óleo', horas: 1.0 },
      { id: 'ks_2', descricao: 'Substituir filtros de combustível e purgar sistema de injeção', horas: 0.75 },
      { id: 'ks_3', descricao: 'Substituir filtro de ar e inspecionar condutas de admissão', horas: 0.5 },
      { id: 'ks_4', descricao: 'Verificação de níveis (líquido refrigeração, hidráulico e travões)', horas: 0.5 },
      { id: 'ks_5', descricao: 'Engraxar e lubrificar todos os pontos de massa e articulações', horas: 0.75 },
      { id: 'ks_6', descricao: 'Inspeção geral de folgas, correias, iluminação e teste de funcionamento', horas: 0.5 }
    ]
  },
  {
    id: 'kit_250h_geral',
    codigo: 'KIT-250H',
    nome: 'Kit Manutenção Intermédia 250 Horas',
    descricao: 'Serviço rápido de mudança de óleo, filtro de óleo e verificação de pontos críticos.',
    marcaModelo: 'Geral',
    horasIntervalo: 250,
    kmsIntervalo: 10000,
    pecas: [
      { id: 'kp_250_1', referencia: 'FL-OIL-01', designacao: 'Filtro de Óleo do Motor', qtd: 1 },
      { id: 'kp_250_2', referencia: 'LUB-15W40', designacao: 'Óleo Motor 15W-40 HD (Litros)', qtd: 20 },
      { id: 'kp_250_3', referencia: 'ANILHA-CARTER', designacao: 'Anilha de Cobre do Bujão Carter', qtd: 1 }
    ],
    servicos: [
      { id: 'ks_250_1', descricao: 'Substituição de óleo de motor e filtro de óleo', horas: 1.0 },
      { id: 'ks_250_2', descricao: 'Verificação e reposição de níveis gerais e engraxamento', horas: 0.5 }
    ]
  },
  {
    id: 'kit_1000h_geral',
    codigo: 'KIT-1000H',
    nome: 'Kit Revisão Completa 1.000 Horas',
    descricao: 'Revisão profunda com todos os filtros (incluindo hidráulico e ar secundário), fluidos e afinações.',
    marcaModelo: 'Geral',
    horasIntervalo: 1000,
    kmsIntervalo: 30000,
    pecas: [
      { id: 'kp_1000_1', referencia: 'FL-OIL-01', designacao: 'Filtro de Óleo do Motor', qtd: 1 },
      { id: 'kp_1000_2', referencia: 'FL-COMB-01', designacao: 'Filtro de Combustível Principal', qtd: 1 },
      { id: 'kp_1000_3', referencia: 'FL-DEC-01', designacao: 'Pré-filtro Combustível / Decantador', qtd: 1 },
      { id: 'kp_1000_4', referencia: 'FL-AR-01', designacao: 'Filtro de Ar Motor (Primário)', qtd: 1 },
      { id: 'kp_1000_5', referencia: 'FL-AR-02', designacao: 'Filtro de Ar Motor (Secundário/Segurança)', qtd: 1 },
      { id: 'kp_1000_6', referencia: 'FL-HID-01', designacao: 'Filtro de Retorno Hidráulico', qtd: 1 },
      { id: 'kp_1000_7', referencia: 'LUB-15W40', designacao: 'Óleo Motor 15W-40 HD (Litros)', qtd: 20 },
      { id: 'kp_1000_8', referencia: 'ANILHA-CARTER', designacao: 'Anilha de Cobre do Bujão Carter', qtd: 1 }
    ],
    servicos: [
      { id: 'ks_1000_1', descricao: 'Mudança de óleo motor, anilha e filtro de óleo', horas: 1.0 },
      { id: 'ks_1000_2', descricao: 'Substituição de filtros de combustível principal e decantador', horas: 0.75 },
      { id: 'ks_1000_3', descricao: 'Substituição de filtros de ar primário e secundário', horas: 0.5 },
      { id: 'ks_1000_4', descricao: 'Substituição do filtro hidráulico e purga', horas: 1.0 },
      { id: 'ks_1000_5', descricao: 'Engraxamento completo e aperto geral de fixações estruturais', horas: 1.0 },
      { id: 'ks_1000_6', descricao: 'Teste operacional e calibração de comandos', horas: 0.75 }
    ]
  }
];

const INITIAL_FOLHAS_SERVICO: FolhaServico[] = [
  {
    id: 'fs_001',
    numero: 'FS26001',
    tipo: 'Oficina',
    data: new Date().toISOString().split('T')[0],
    status: 'Concluído',
    empresaId: 'E009',
    clienteId: 'cli_001',
    equipamentoId: 'eq_001',
    matricula: 'CH-28-LN',
    marca: 'Goupil',
    modelo: 'G4',
    nSerie: 'G4-2021-0081',
    kmsAtuais: 32400,
    horasAtuais: 1420,
    localizacao: 'Oficina Principal HP - Box 2',
    localizacaoTipo: 'oficina',
    distanciaKms: 0,
    anomalias: 'Perda de pressão no circuito de travagem traseiro e revisão dos 185.000km.',
    servicos: [
      { id: 's1', descricao: 'Diagnóstico computadorizado sistema EBS / WABCO', horas: 1.5, valorHora: 38.5, concluido: true, tecnico: 'RF', dataConclusao: '28/08/2026', iniciaisConclusao: 'RF' },
      { id: 's2', descricao: 'Substituição de pastilhas de travão e sangramento de circuito', horas: 3.0, valorHora: 38.5, concluido: true, tecnico: 'HP', dataConclusao: '28/08/2026', iniciaisConclusao: 'HP' }
    ],
    servicosAdicionais: [],
    pecas: [
      { id: 'p1', pecaId: 'pec_003', referencia: 'PAST-FR-MERC', designacao: 'Jogo Pastilhas Travão Frente Brembo HD', qtd: 2, precoUnitario: 128.0, concluido: true, isLivre: false, iniciaisConclusao: 'HP' },
      { id: 'p2', pecaId: 'pec_002', referencia: 'OLE-10W40-S', designacao: 'Óleo Motor 10W40 Sintético (Litro)', qtd: 32, precoUnitario: 9.5, concluido: true, isLivre: false, dataConclusao: '28/08/2026', iniciaisConclusao: 'RF' }
    ],
    pecasAdicionais: [],
    mensagens: [
      { id: 'm1', user: 'Hugo Portugal', text: 'Viatura deu entrada na oficina. Sensor de desgaste ativo no eixo traseiro.', time: '09:15' },
      { id: 'm2', user: 'Sérgio Santos (Cliente)', text: 'Aprovada substituição imediata.', time: '10:30' }
    ],
    fotos: [],
    fotosCliente: [],
    notasCliente: 'Entrega efetuada com sucesso.',
    notasInternas: 'Verificado e testado.',
    previsaoRevisaoKms: 225000,
    previsaoRevisaoHoras: 5000,
    dataEntradaOficina: new Date().toISOString().split('T')[0],
    dataRequisicao: new Date().toISOString().split('T')[0],
    dataConclusao: new Date().toISOString().split('T')[0],
    equipamentoFuncionando: 'Sim',
    equipamentoOperacional: 'Sim',
    equipamentoFinalizado: 'Sim'
  },
  {
    id: 'fs_002',
    numero: 'FS26002',
    tipo: 'Assistência Técnica',
    data: new Date().toISOString().split('T')[0],
    status: 'Concluído',
    empresaId: 'E001',
    clienteId: 'cli_002',
    equipamentoId: 'eq_002',
    matricula: '93-TX-72',
    marca: 'Goupil',
    modelo: 'G4',
    kmsAtuais: 18500,
    horasAtuais: 940,
    localizacao: 'Prezero Maia',
    localizacaoTipo: 'estaleiro',
    distanciaKms: 24,
    anomalias: 'Intervenção no sistema elétrico.',
    servicos: [
      { id: 's3', descricao: 'Diagnóstico e reparação', horas: 4.0, valorHora: 42.0, concluido: true, tecnico: 'CM', dataConclusao: '27/08/2026', iniciaisConclusao: 'CM' }
    ],
    servicosAdicionais: [],
    pecas: [],
    pecasAdicionais: [],
    mensagens: [],
    fotos: [],
    fotosCliente: [],
    notasCliente: 'Trabalho concluído.',
    previsaoRevisaoKms: 0,
    previsaoRevisaoHoras: 4000,
    dataEntradaOficina: '',
    dataRequisicao: new Date(Date.now() - 3600000 * 48).toISOString().split('T')[0],
    dataConclusao: new Date().toISOString().split('T')[0],
    equipamentoFuncionando: 'Sim',
    equipamentoOperacional: 'Sim',
    equipamentoFinalizado: 'Sim'
  },
  {
    id: 'fs_003',
    numero: 'FS26003',
    tipo: 'Contrato',
    data: new Date().toISOString().split('T')[0],
    status: 'Concluído',
    empresaId: 'E005',
    clienteId: 'cli_003',
    equipamentoId: 'eq_003',
    matricula: '16-UA-69',
    marca: 'Goupil',
    modelo: 'G4',
    kmsAtuais: 44300,
    horasAtuais: 2100,
    localizacao: 'Oficinas Mecânicas - CM COIMBRA',
    localizacaoTipo: 'oficina',
    distanciaKms: 0,
    anomalias: 'Manutenção periódica + Revisão geral.',
    servicos: [
      { id: 's4', descricao: 'Revisão geral', horas: 2.0, valorHora: 38.5, concluido: true, tecnico: 'RF', dataConclusao: '28/08/2026', iniciaisConclusao: 'RF' }
    ],
    servicosAdicionais: [],
    pecas: [],
    pecasAdicionais: [],
    mensagens: [],
    fotos: [],
    fotosCliente: [],
    notasCliente: 'Entregar com viatura lavada.',
    previsaoRevisaoKms: 45000,
    previsaoRevisaoHoras: 1200,
    dataEntradaOficina: new Date(Date.now() - 3600000 * 12).toISOString().split('T')[0],
    dataRequisicao: new Date(Date.now() - 3600000 * 12).toISOString().split('T')[0],
    dataConclusao: new Date().toISOString().split('T')[0],
    equipamentoFuncionando: 'Sim',
    equipamentoOperacional: 'Sim',
    equipamentoFinalizado: 'Sim'
  }
];

const INITIAL_PROPOSTAS: Proposta[] = [
  {
    id: 'prop_001',
    numero: 'PR26001',
    data: new Date().toISOString().split('T')[0],
    dataValidade: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    status: 'Enviada',
    empresaId: 'emp_001',
    nomeEmpresa: 'Construções & Pavimentos Silva, Lda',
    clienteId: 'cli_001',
    nomeCliente: 'Eng. António Silva',
    equipamentoId: 'eq_003',
    matricula: '98-BB-12',
    marcaModelo: 'Iveco Daily 35S15',
    descricao: 'Orçamento para substituição completa do kit de embraiagem e revisão geral.',
    condicoesPagamento: 'Pronto pagamento com 2% de desconto ou 30 dias.',
    prazoEntrega: '3 dias úteis após adjudicação.',
    garantia: '12 meses para peças novas e mão de obra.',
    linhas: [
      { id: 'l1', tipo: 'servico', codigo: 'MO-MEC', descricao: 'Mão-de-Obra Mecânica Especializada (Substituição de embraiagem)', quantidade: 6, precoUnitario: 38.5, desconto: 5, taxaIva: 23, subtotal: 219.45 },
      { id: 'l2', tipo: 'peca', codigo: 'KIT-EMB-IVECO', descricao: 'Kit de Embraiagem Completo com Rolamento de Encosto Sachs', quantidade: 1, precoUnitario: 380.0, desconto: 10, taxaIva: 23, subtotal: 342.0 },
      { id: 'l3', tipo: 'peca', codigo: 'OLEO-CX-75W80', descricao: 'Valvulina Óleo de Caixa de Velocidades Sintético', quantidade: 3, precoUnitario: 14.0, desconto: 0, taxaIva: 23, subtotal: 42.0 }
    ],
    totalSemIva: 603.45,
    totalIva: 138.79,
    totalComIva: 742.24
  }
];

const INITIAL_CONTRATOS: Contrato[] = [
  {
    id: 'ct_001',
    numero: 'CT26001',
    empresaId: 'emp_002',
    nomeEmpresa: 'TransLogística Ibérica S.A.',
    dataInicio: '2026-01-01',
    dataFim: '2026-12-31',
    equipamentosIds: ['eq_001', 'eq_004'],
    valorMensal: 450.0,
    periodicidade: 'Mensal',
    visitasPorPeriodo: 2,
    status: 'Ativo',
    notas: 'Inclui revisões preventivas mensais e assistência 24/7 na zona norte.'
  }
];

function notifyChange(collection: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('oficina_hp_db_changed', { detail: { collection } }));
  }
}

const INITIAL_TAREFAS: Tarefa[] = [
  {
    id: 'tar_001',
    numero: 'TAR26001',
    descricao: 'Verificar nível do óleo e filtros do elevador de 5T',
    prioridade: 'Alta',
    responsavel: 'Hugo Portugal',
    dataLimite: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    notasAdicionais: 'Utilizar óleo hidráulico ISO VG 46 do armazém B.',
    status: 'Pendente',
    criadoPorIniciais: 'HP',
    criadoPorNome: 'Hugo Portugal',
    dataCriacao: new Date().toISOString().split('T')[0]
  },
  {
    id: 'tar_002',
    numero: 'TAR26002',
    descricao: 'Calibrar máquina de alinhamento 3D e atualizar base de dados',
    prioridade: 'Normal',
    responsavel: 'Rui Fernandes',
    dataLimite: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    notasAdicionais: 'Contactar suporte técnico caso haja erro de firmware.',
    status: 'Em Curso',
    criadoPorIniciais: 'HP',
    criadoPorNome: 'Hugo Portugal',
    dataCriacao: new Date().toISOString().split('T')[0]
  },
  {
    id: 'tar_003',
    numero: 'TAR26003',
    descricao: 'Organização do lote de pneus e baterias usadas para reciclagem',
    prioridade: 'Normal',
    responsavel: 'Carlos Mendes',
    dataLimite: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    notasAdicionais: 'Empilhar de acordo com normas ambientais.',
    status: 'Concluída',
    criadoPorIniciais: 'RF',
    criadoPorNome: 'Rui Fernandes',
    dataCriacao: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    concluidoPorIniciais: 'CM',
    concluidoPorNome: 'Carlos Mendes',
    dataConclusao: new Date().toISOString().split('T')[0]
  }
];

export const INITIAL_AUTOMACOES: AutomacaoItem[] = [
  {
    id: 'auto_001',
    nome: 'Envio do Planeamento Semanal em PDF',
    descricao: 'Envia automaticamente o mapa semanal com folhas de serviço, visitas e lista de folhas em aberto para a direção técnica.',
    tipo: 'email_planeamento',
    frequencia: 'Todas as Segundas-feiras às 07:30',
    cronExpr: '30 7 * * 1',
    ativo: true,
    destinatarios: ['hugo@grau-maquinaria.com'],
    canaisEnvio: ['email'],
    anexoTipo: 'pdf',
    icone: 'Calendar',
    ultimoDisparo: 'Hoje às 00:30',
    proximoDisparo: 'Segunda-feira às 07:30'
  },
  {
    id: 'auto_001_b',
    nome: 'Quadro de Atividade Semanal & Produção em PDF',
    descricao: 'Envia o relatório semanal de produção consolidado (serviços e tarefas concluídas/abertas) aos domingos.',
    tipo: 'email_atividade_semanal',
    frequencia: 'Todos os Domingos às 09:00',
    cronExpr: '0 9 * * 0',
    ativo: true,
    destinatarios: ['hugo@grau-maquinaria.com'],
    canaisEnvio: ['email'],
    anexoTipo: 'pdf',
    icone: 'Activity',
    ultimoDisparo: 'Hoje às 01:00',
    proximoDisparo: 'Domingo às 09:00'
  },
  {
    id: 'auto_001_c',
    nome: 'Quadro Diário de Tempos de Resposta & Imobilização em PDF (A3)',
    descricao: 'Envia diariamente às 06h00 (dias de semana) 3 relatórios em PDF A3 (Oficina, Assistência & Contratos, Geral) com o resumo executivo das médias no corpo do email.',
    tipo: 'email_tempos_resposta',
    frequencia: 'Todos os dias da semana às 06:00',
    cronExpr: '0 6 * * 1-5',
    ativo: true,
    destinatarios: ['hugo@grau-maquinaria.com'],
    canaisEnvio: ['email'],
    anexoTipo: 'pdf',
    icone: 'Timer',
    proximoDisparo: 'Dias de semana às 06:00'
  },
  {
    id: 'auto_001_d',
    nome: 'Follow-up de Tarefas Pendentes & Alertas por Email',
    descricao: 'Verifica as tarefas por concluir na oficina, prazos limites e tarefas com pedidos de acompanhamento, enviando um email com o ponto de situação e pedidos de confirmação.',
    tipo: 'alerta_tarefas_pendentes',
    frequencia: 'Todos os dias úteis às 17:30',
    cronExpr: '30 17 * * 1-5',
    ativo: true,
    destinatarios: ['hugo@grau-maquinaria.com'],
    canaisEnvio: ['email'],
    anexoTipo: 'nenhum',
    icone: 'BellRing',
    proximoDisparo: 'Hoje às 17:30'
  },
  {
    id: 'auto_002',
    nome: 'Alerta de Ruptura / Stock Mínimo de Peças',
    descricao: 'Dispara um aviso por email quando qualquer artigo do catálogo atinge ou fica abaixo do stock mínimo de segurança.',
    tipo: 'alerta_stock',
    frequencia: 'Diário (às 08:00)',
    cronExpr: '0 8 * * *',
    ativo: true,
    destinatarios: ['hugo@grau-maquinaria.com'],
    canaisEnvio: ['email', 'notificacao'],
    anexoTipo: 'nenhum',
    icone: 'PackageAlert',
    ultimoDisparo: 'Ontem às 08:00',
    proximoDisparo: 'Amanhã às 08:00'
  },
  {
    id: 'auto_003',
    nome: 'Lembrete de Revisão Preventiva por Kms / Horas',
    descricao: 'Analisa as viaturas e equipamentos da frota e envia aviso quando faltarem menos de 1.000 Km ou 50 Horas para a próxima revisão.',
    tipo: 'alerta_revisao',
    frequencia: 'Semanal (Sextas-feiras às 17:00)',
    cronExpr: '0 17 * * 5',
    ativo: false,
    destinatarios: ['hugo@grau-maquinaria.com'],
    canaisEnvio: ['email'],
    anexoTipo: 'pdf',
    icone: 'Truck',
    proximoDisparo: 'Sexta-feira às 17:00'
  },
  {
    id: 'auto_004',
    nome: 'Notificação ao Cliente de Obra Concluída',
    descricao: 'Envia um email automático ao cliente da viatura quando a Folha de Serviço passa para o estado "FEITO - Faturar" ou "Finalizado".',
    tipo: 'notificacao_cliente',
    frequencia: 'Instantâneo (Ao alterar estado)',
    ativo: false,
    destinatarios: ['hugo@grau-maquinaria.com'],
    canaisEnvio: ['email']
  }
];

export function normalizeFolhaServico(f: any): FolhaServico {
  let status: StatusFolhaServico = f.status || 'Concluído';
  let requisicao: 'Sim' | 'Não' = f.requisicao || 'Não';
  let faturacao: any = f.faturacao || 'Pendente';

  const s = (f.status || '').trim();

  // Legacy mappings
  if (s.startsWith('AT - ') || s.startsWith('OF - ') || s.startsWith('CT - ') || s.startsWith('EF - ') || s.startsWith('FEITO - ') || s.includes(' – ')) {
    if (s.toLowerCase().includes('com requisição') || s.toLowerCase().includes('com requisicao')) {
      requisicao = 'Sim';
    } else if (s.toLowerCase().includes('sem requisição') || s.toLowerCase().includes('sem requisicao')) {
      requisicao = 'Não';
    }

    if (s.includes('A ser intervencionado') || s.includes('Em Intervenção') || s.includes('Em intervenção')) {
      status = 'A ser intervencionado';
    } else if (s.includes('Pedido de Assistência')) {
      status = 'Pedido de Assistência';
    } else if (s.includes('Fazer orçamento')) {
      status = 'Fazer orçamento';
    } else if (s.includes('Enviar orçamento') || s.includes('Enviar proposta')) {
      status = 'Enviar orçamento';
      if (s.includes('Enviar proposta')) faturacao = 'Enviar proposta';
    } else if (s.includes('Orçamento Enviado') || s.includes('Orçamento enviado') || s.includes('Aguardar resposta')) {
      status = 'Orçamento enviado – Aguardar resposta';
    } else if (s.includes('Aguardar agenda') || s.includes('Agendar') || s === 'A Agendar') {
      status = 'Aguardar agenda';
    } else if (s.includes('Agendado')) {
      status = 'Agendado';
    } else if (s.includes('Aguardar viatura')) {
      status = 'Aguardar viatura';
    } else if (s.includes('Aguardar peças')) {
      status = 'Aguardar peças';
    } else if (s.startsWith('FEITO') || s === 'Feito' || s === 'EF - Feito') {
      status = 'Concluído';
      if (s.includes('Faturado')) faturacao = 'Faturado';
      else if (s.includes('Faturar')) faturacao = 'Faturar';
      else if (s.includes('Aguardar Requisição')) faturacao = 'Aguardar Requisição';
      else if (s.includes('Submeter Garantia')) faturacao = 'Submeter Garantia';
      else if (s.includes('Aguardar Garantia')) faturacao = 'Garantia submetida';
      else if (s.includes('Resolvido') || s === 'Feito') faturacao = 'Pendente';
    }
  }

  return {
    ...f,
    status,
    requisicao,
    faturacao
  };
}

export const db = {
  get<T>(key: string): T[] {
    try {
      const parsed = getCollectionRaw(key) as T[] | null;
      if (!parsed || !Array.isArray(parsed)) return [];
      if (key === STORAGE_KEYS.FOLHAS_SERVICO) {
        return parsed.map(item => normalizeFolhaServico(item)) as unknown as T[];
      }
      return parsed;
    } catch {
      return [];
    }
  },

  save<T>(key: string, items: T[], options?: { skipPush?: boolean }): void {
    setCollectionCache(key, items);
    notifyChange(key);
    if (!options?.skipPush) {
      // Push automatically to Cloud/Server immediately in background (with auto-chunking for large collections)
      syncPushToCloud(key, items, { immediate: true }).catch(err => {
        console.warn('[Cloud Sync Push Background Error]', err);
      });
    }
  },

  getSingle<T>(key: string, id: string): T | undefined {
    const list = this.get<any>(key);
    return list.find(item => item.id === id);
  },

  insert<T extends { id?: string } = any>(key: string, item: T): T {
    let sanitizedItem: any = { ...item };
    const now = new Date().toISOString();
    if (key === STORAGE_KEYS.FOLHAS_SERVICO) {
      sanitizedItem = sanitizeFolhaServico(sanitizedItem);
    } else {
      sanitizedItem.updatedAt = now;
      sanitizedItem.atualizadoEm = now;
    }
    const list = this.get<T>(key);
    const updated = [sanitizedItem as T, ...list];
    this.save(key, updated, { skipPush: true });
    syncPushItemToServer(key, sanitizedItem).catch(() => {});
    return sanitizedItem as T;
  },

  update<T = any>(key: string, id: string, item: Partial<T>): T | undefined {
    const list = this.get<any>(key);
    const itemNumUpper = (item as any)?.numero ? String((item as any).numero).trim().toUpperCase() : '';
    const index = list.findIndex((i: any) =>
      i.id === id || (itemNumUpper && i.numero && String(i.numero).trim().toUpperCase() === itemNumUpper)
    );
    if (index === -1) return undefined;
    let merged = { ...list[index], ...item };
    const now = new Date().toISOString();
    if (key === STORAGE_KEYS.FOLHAS_SERVICO) {
      merged = sanitizeFolhaServico(merged);
    } else {
      merged.updatedAt = now;
      merged.atualizadoEm = now;
    }
    list[index] = merged as T;
    this.save(key, list, { skipPush: true });
    syncPushItemToServer(key, merged).catch(() => {});
    return merged as T;
  },

  delete(key: string, id: string): boolean {
    const list = this.get<any>(key);
    const target = list.find((i: any) => i.id === id);
    const filtered = list.filter((i: any) => i.id !== id);
    if (filtered.length !== list.length) {
      this.save(key, filtered, { skipPush: true });
      syncDeleteItemOnServer(key, id, target?.numero).catch(() => {});
      return true;
    }
    return false;
  },

  getConfig(): ConfiguracaoOficina {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CONFIGURACAO);
      if (!data) {
        safeLocalStorageSet(STORAGE_KEYS.CONFIGURACAO, JSON.stringify(DEFAULT_CONFIG));
        return DEFAULT_CONFIG;
      }
      return { ...DEFAULT_CONFIG, ...JSON.parse(data) };
    } catch {
      return DEFAULT_CONFIG;
    }
  },

  saveConfig(config: Partial<ConfiguracaoOficina>): ConfiguracaoOficina {
    const current = this.getConfig();
    const updated = { ...current, ...config };
    safeLocalStorageSet(STORAGE_KEYS.CONFIGURACAO, JSON.stringify(updated));
    if (updated.pocketbaseUrl) {
      safeLocalStorageSet('oficina_hp_pb_url', updated.pocketbaseUrl);
    }
    notifyChange(STORAGE_KEYS.CONFIGURACAO);
    return updated;
  },

  initSeed(): void {
    // Run emergency storage cleanup immediately on startup to free space
    optimizeLocalStorageQuota();

    if (!localStorage.getItem(STORAGE_KEYS.EMPRESAS)) {
      this.save(STORAGE_KEYS.EMPRESAS, INITIAL_EMPRESAS);
    }
    if (!localStorage.getItem(STORAGE_KEYS.CLIENTES)) {
      this.save(STORAGE_KEYS.CLIENTES, INITIAL_CLIENTES);
    }
    if (!localStorage.getItem(STORAGE_KEYS.EQUIPAMENTOS)) {
      this.save(STORAGE_KEYS.EQUIPAMENTOS, INITIAL_EQUIPAMENTOS);
    }
    if (!localStorage.getItem(STORAGE_KEYS.PECAS_CATALOGO)) {
      this.save(STORAGE_KEYS.PECAS_CATALOGO, INITIAL_PECAS);
    }
    if (!localStorage.getItem(STORAGE_KEYS.FOLHAS_SERVICO)) {
      this.save(STORAGE_KEYS.FOLHAS_SERVICO, INITIAL_FOLHAS_SERVICO);
    }
    if (!localStorage.getItem(STORAGE_KEYS.PROPOSTAS)) {
      this.save(STORAGE_KEYS.PROPOSTAS, INITIAL_PROPOSTAS);
    }
    if (!localStorage.getItem(STORAGE_KEYS.CONTRATOS)) {
      this.save(STORAGE_KEYS.CONTRATOS, INITIAL_CONTRATOS);
    }
    if (!localStorage.getItem(STORAGE_KEYS.TAREFAS)) {
      this.save(STORAGE_KEYS.TAREFAS, INITIAL_TAREFAS);
    }
    if (!localStorage.getItem(STORAGE_KEYS.VISITAS)) {
      const sampleVisitas: VisitaCliente[] = [
        {
          id: 'vis_01',
          numero: 'VIS26001',
          data: new Date().toISOString().split('T')[0],
          hora: '09:30',
          empresaId: 'emp_01',
          nomeEmpresa: 'TransLopes & Filhos, Lda.',
          nomeContacto: 'António Lopes',
          telefone: '912 345 678',
          morada: 'Braga',
          tecnico: 'Hugo Portugal',
          motivo: 'Diagnóstico no Terreno',
          status: 'Agendada',
          notas: 'Verificação do sistema hidráulico no camião 45-ZZ-89.',
          dataCriacao: new Date().toISOString().split('T')[0]
        },
        {
          id: 'vis_02',
          numero: 'VIS26002',
          data: new Date(Date.now() + 86400000).toISOString().split('T')[0],
          hora: '14:00',
          empresaId: 'emp_02',
          nomeEmpresa: 'Rodoviária do Norte, S.A.',
          nomeContacto: 'Eng. Manuel Ribeiro',
          telefone: '934 567 890',
          morada: 'Porto',
          tecnico: 'Rui Fernandes',
          motivo: 'Levantamento de Obra',
          status: 'Agendada',
          notas: 'Peritagem da frota de autocarros para contrato de manutenção.',
          dataCriacao: new Date().toISOString().split('T')[0]
        }
      ];
      this.save(STORAGE_KEYS.VISITAS, sampleVisitas);
    }
    if (!localStorage.getItem(STORAGE_KEYS.UTILIZADORES)) {
      this.save(STORAGE_KEYS.UTILIZADORES, USERS);
    }
    if (!localStorage.getItem(STORAGE_KEYS.KITS_MANUTENCAO)) {
      this.save(STORAGE_KEYS.KITS_MANUTENCAO, INITIAL_KITS_MANUTENCAO);
    }
    if (!localStorage.getItem(STORAGE_KEYS.AUTOMACOES)) {
      this.save(STORAGE_KEYS.AUTOMACOES, INITIAL_AUTOMACOES);
    } else {
      // Ensure new default automations like auto_001_c are merged into existing list
      const existingAutos = this.get<AutomacaoItem>(STORAGE_KEYS.AUTOMACOES);
      let changedAutos = false;
      INITIAL_AUTOMACOES.forEach(initAuto => {
        if (!existingAutos.some(a => a.id === initAuto.id || a.tipo === initAuto.tipo)) {
          existingAutos.push(initAuto);
          changedAutos = true;
        }
      });
      if (changedAutos) {
        this.save(STORAGE_KEYS.AUTOMACOES, existingAutos);
      }
    }
    if (!localStorage.getItem(STORAGE_KEYS.CONFIGURACAO)) {
      localStorage.setItem(STORAGE_KEYS.CONFIGURACAO, JSON.stringify(DEFAULT_CONFIG));
    }

    // Consolidation migration for duplicate / alias companies
    try {
      const COMPANY_CONSOLIDATION_MAP: Record<string, string> = {
        "C.M. ALBERGARIA": "MUNICIPIO DE ALBERGARIA A VELHA",
        "C.M. ALENQUER": "MUNICIPIO DE ALENQUER",
        "C.M. ALFANDEGA DA FÉ": "MUNICIPIO DE ALFANDEGA DA FE",
        "C.M. ALMADA": "MUNICIPIO DE ALMADA",
        "C.M. ARCOS DE VALDEVEZ": "MUNICIPIO DE ARCOS DE VALDEVEZ",
        "C.M. AROUCA": "MUNICIPIO DE AROUCA",
        "C.M. ARRAIOLOS": "MUNICIPIO DE ARRAIOLOS",
        "C.M. BAIÃO": "MUNICIPIO DE BAIÃO",
        "C.M. BARCELOS": "MUNICIPIO DE BARCELOS",
        "C.M. BEJA": "MUNICIPIO DE BEJA",
        "C.M. BRAGA": "MUNICIPIO DE BRAGA",
        "C.M. CALDAS DA RAINHA": "MUNICIPIO DE CALDAS DA RAINHA",
        "C.M. CAMINHA": "MUNICIPIO DE CAMINHA",
        "C.M. CARRAZEDA DE ANSIÃES": "MUNICIPIO DE CARRAZEDA ANSIAES",
        "C.M. CHAVES": "MUNICIPIO DE CHAVES",
        "C.M. CHEVES": "MUNICIPIO DE CHAVES",
        "C.M. CINFÃES": "MUNICIPIO DE CINFÃES",
        "C.M. Coimbra": "MUNICIPIO DE COIMBRA",
        "C.M. CONDEIXA": "MUNICIPIO DE CONDEIXA A NOVA",
        "C.M. CORVO": "MUNICIPIO DO CORVO",
        "C.M. ÉVORA": "MUNICIPIO DE EVORA",
        "C.M. FORNOS DE ALGODRES": "MUNICIPIO DE FORNOS DE ALGODRES",
        "C.M. GOUVEIA": "MUNICIPIO DE GOUVEIA",
        "C.M. Guimarães": "MUNICIPIO DE GUIMARÃES",
        "C.M. LAGOS": "MUNICIPIO DE LAGOS",
        "C.M. LOULÉ": "MUNICIPIO DE LOULE",
        "C.M. LOUSADA": "MUNICIPIO DE LOUSADA",
        "C.M. MACEDO DE CAVALEIROS": "MUNICIPIO DE MACEDO DE CAVALEIROS",
        "C.M. MAFRA": "MUNICIPIO DE MAFRA",
        "C.M. MARVÃO": "MUNICIPIO DE MARVAO",
        "C.M. MATOSINHOS": "MUNICIPIO MATOSINHOS",
        "C.M. MELGAÇO": "MUNICIPIO DE MELGAÇO",
        "C.M. MIRA": "MUNICIPIO DE MIRA",
        "C.M. MOGADOURO": "MUNICIPIO DE MOGADOURO",
        "C.M. MONTEMOR-O-NOVO": "MUNICIPIO DE MONTEMOR O NOVO",
        "C.M. NAZARÉ": "SERVICOS MUNICIPALIZADOS CAMARA MUNICIPAL CONCELHO NAZARE",
        "C.M. ÓBIDOS": "MUNICIPIO DE OBIDOS",
        "C.M. ODEMIRA": "MUNICIPIO DE ODEMIRA",
        "C.M. Oeiras": "MUNICIPIO DE OEIRAS",
        "C.M. OLIV. DO HOSPITAL": "MUNICIPIO DE OLIVEIRA DO BAIRRO",
        "C.M. OLIVEIRA DO HOSPITAL": "MUNICIPIO DE OLIVEIRA DO HOSPITAL",
        "C.M. OVAR": "MUNICIPIO OVAR",
        "C.M. PAÇOS DE FERREIRA": "MUNICIPIO DE PAÇOS DE FERREIRA",
        "C.M. PAREDES": "MUNICIPIO DE PAREDES",
        "C.M. PINHEL": "MUNICIPIO DE PINHEL",
        "C.M. POMBAL": "MUNICIPIO DE POMBAL",
        "C.M. PONTE DE LIMA": "MUNICIPIO DE PONTE DE LIMA",
        "C.M. PONTE DE SOR": "MUNICIPIO DE PONTE DE SOR",
        "C.M. PORTEL": "MUNICIPIO DE PORTEL",
        "C.M. PORTO": "MUNICIPIO PORTO",
        "C.M. PORTTO": "MUNICIPIO PORTO",
        "C.M. PÓVOA DE VARZIM": "MUNICIPIO DA POVOA DE VARZIM",
        "C.M. REGUENGOS DE MONSAR": "MUNICIPIO DE REGUENGOS MONSARAZ",
        "C.M. REGUENGOS DE MONSARAZ": "MUNICIPIO DE REGUENGOS MONSARAZ",
        "C.M. S. J. MADEIRA": "MUNICIPIO DE SAO JOAO DA MADEIRA",
        "C.M. S. PEDRO DO SUL": "MUNICIPIO DE S PEDRO SUL",
        "C.M. S.BRÁS DE ALPORTEL": "MUNICIPIO DE S BRAS DE ALPORTEL",
        "C.M. SANTARÉM": "MUNICIPIO DE SANTAREM",
        "C.M. Santiago de Cacém": "MUNICIPIO SANTIAGO CACEM",
        "C.M. SÃO BRÁS DE ALPORTEL": "MUNICIPIO DE S BRAS DE ALPORTEL",
        "C.M. SERPA": "MUNICIPIO DE SERPA",
        "C.M. SESIMBRA": "MUNICIPIO DE SESIMBRA",
        "C.M. SOURE": "MUNICIPIO DE SOURE",
        "C.M. Trancoso": "MUNICIPIO DE TRANCOSO",
        "C.M. VALENÇA": "MUNICIPIO DE VALENÇA",
        "C.M. VALPAÇOS": "MUNICIPIO DE VALPACOS",
        "C.M. VESEU": "MUNICIPIO DE VISEU",
        "C.M. VIANA DO ALENTEJO": "MUNICIPIO DE VIANA DO ALENTEJO",
        "C.M. VILA FLOR": "MUNICIPIO DE VILA FLOR",
        "C.M. VINHAIS": "MUNICIPIO DE VINHAIS",
        "C.M. VISEU": "MUNICIPIO DE VISEU",
        "PORTO AMBIENTE": "EMAP - EMPRESA MUNICIPAL DE AMBIENTE DO PORTO",
        "J. F. ALFRAGIDE": "FREGUESIA DE ALFRAGIDE",
        "J. F. MODIVAS": "Freguesia de Modivas",
        "J.F VALBOM E JOVIM": "UF GONDOMAR (SAO COSME), VALBOM E JOVIM",
        "J.F. ARCA E PONTE DE LIMA": "JF de Arca e Ponte de Lima",
        "J.F. ARROIOS - VECORENT": "FREGUESIA DE ARROIOS",
        "J.F. ARROIOS FOLHA - 01": "FREGUESIA DE ARROIOS",
        "J.F. CAMPOLIDE": "FREGUESIA DE CAMPOLIDE",
        "J.F. ENCOSTA DO SOL": "Freguesia de Encosta do Sol",
        "J.F. ESTRELA": "Freguesia de Estrela",
        "J.F. ODIVELAS": "Freguesia de Odivelas",
        "MAIA AMBIENTE": "MAIAMBIENTE, EM",
        "MARINA VILAMOURA": "MARINA DE VILAMOURA SA",
        "PREZERO - ACE": "PREZERO PORTUGAL - ECOAMBIENTE",
        "PRÉ-ZERO - ECOAMBIENTE": "PREZERO PORTUGAL - ECOAMBIENTE",
        "SANTIAGO DO CACÉM": "MUNICIPIO SANTIAGO CACEM",
        "VIMÁGUA": "VIMAGUA EMPRESA DE AGUA E SANEAMENTO DE GUIMARÃES E VIZ",
        "VECORENT – J.F. ARROIOS": "FREGUESIA DE ARROIOS"
      };

      const existingEmpresas = this.get<Empresa>(STORAGE_KEYS.EMPRESAS);
      if (existingEmpresas && existingEmpresas.length > 0) {
        const idRemap = new Map<string, string>();
        const empresaByName = new Map<string, Empresa>();
        existingEmpresas.forEach(e => {
          empresaByName.set(e.nome.trim().toUpperCase(), e);
        });

        const oldToTarget = new Map<string, string>();
        for (const [oldName, targetName] of Object.entries(COMPANY_CONSOLIDATION_MAP)) {
          if (oldName.trim().toUpperCase() !== targetName.trim().toUpperCase()) {
            oldToTarget.set(oldName.trim().toUpperCase(), targetName.trim());
          }
        }

        let hasChanges = false;
        existingEmpresas.forEach(emp => {
          const norm = emp.nome.trim().toUpperCase();
          if (oldToTarget.has(norm)) {
            const targetName = oldToTarget.get(norm)!;
            let targetEmp = empresaByName.get(targetName.toUpperCase());
            if (!targetEmp) {
              targetEmp = existingEmpresas.find(e => e.nome.trim().toUpperCase() === targetName.toUpperCase());
            }

            if (targetEmp && targetEmp.id !== emp.id) {
              idRemap.set(emp.id, targetEmp.id);
              hasChanges = true;
              if (Array.isArray(emp.estaleiros) && emp.estaleiros.length > 0) {
                if (!Array.isArray(targetEmp.estaleiros)) targetEmp.estaleiros = [];
                emp.estaleiros.forEach(est => {
                  if (!targetEmp!.estaleiros.some(te => te.nome === est.nome || te.id === est.id)) {
                    targetEmp!.estaleiros.push(est);
                  }
                });
              }
            } else {
              emp.nome = targetName;
              empresaByName.set(targetName.toUpperCase(), emp);
              hasChanges = true;
            }
          }
        });

        if (hasChanges || idRemap.size > 0) {
          // Reassign Clientes
          const existingClientes = this.get<Cliente>(STORAGE_KEYS.CLIENTES);
          if (existingClientes && existingClientes.length > 0) {
            let clChanged = false;
            const updatedClientes = existingClientes.map(c => {
              if (c.empresaId && idRemap.has(c.empresaId)) {
                clChanged = true;
                return { ...c, empresaId: idRemap.get(c.empresaId)! };
              }
              return c;
            });
            if (clChanged) this.save(STORAGE_KEYS.CLIENTES, updatedClientes);
          }

          // Reassign Equipamentos (Veículos)
          const existingEqs = this.get<Equipamento>(STORAGE_KEYS.EQUIPAMENTOS);
          if (existingEqs && existingEqs.length > 0) {
            let eqChanged = false;
            const updatedEqs = existingEqs.map(eq => {
              if (eq.empresaId && idRemap.has(eq.empresaId)) {
                eqChanged = true;
                return { ...eq, empresaId: idRemap.get(eq.empresaId)! };
              }
              return eq;
            });
            if (eqChanged) this.save(STORAGE_KEYS.EQUIPAMENTOS, updatedEqs);
          }

          // Reassign Folhas de Serviço
          const existingFs = this.get<FolhaServico>(STORAGE_KEYS.FOLHAS_SERVICO);
          if (existingFs && existingFs.length > 0) {
            let fsChanged = false;
            const updatedFs = existingFs.map(f => {
              if (f.empresaId && idRemap.has(f.empresaId)) {
                const targetId = idRemap.get(f.empresaId)!;
                fsChanged = true;
                return { ...f, empresaId: targetId };
              }
              return f;
            });
            if (fsChanged) this.save(STORAGE_KEYS.FOLHAS_SERVICO, updatedFs);
          }

          // Delete obsolete duplicate empresas
          const idsToDelete = new Set(idRemap.keys());
          const cleanedEmpresas = existingEmpresas.filter(e => !idsToDelete.has(e.id));
          this.save(STORAGE_KEYS.EMPRESAS, cleanedEmpresas);
        }
      }
    } catch (err) {
      console.warn('Error during company consolidation:', err);
    }

    // Explicit purge of blacklisted / unwanted dummy client entities
    try {
      const PURGE_NAMES = [
        "AGROTERRA SOLUÇÕES AGRÍCOLAS",
        "BASE LOGÍSTICA VILA DO CONDE",
        "CONSTRUÇÕES & PAVIMENTOS SILVA, LDA",
        "ESTALEIRO GAIA",
        "ESTALEIRO MAIA",
        "IBERBATERIAS - SOCIEDADE DE REPRESENTAÇÕES LDA",
        "MARGEMPRISMA, UNIPESSOAL LDA"
      ];

      const empresas = this.get<Empresa>(STORAGE_KEYS.EMPRESAS);
      if (empresas && empresas.length > 0) {
        const deletedIds = new Set<string>();
        const filteredEmpresas = empresas.filter(e => {
          const norm = (e.nome || '').trim().toUpperCase();
          if (PURGE_NAMES.includes(norm) || norm.includes('CONSTRUÇÕES & PAVIMENTOS') || norm.includes('AGROTERRA')) {
            deletedIds.add(e.id);
            return false;
          }
          if (Array.isArray(e.estaleiros)) {
            e.estaleiros = e.estaleiros.filter(est => {
              const estNorm = (est.nome || '').trim().toUpperCase();
              return !PURGE_NAMES.includes(estNorm);
            });
          }
          return true;
        });

        if (deletedIds.size > 0 || filteredEmpresas.length !== empresas.length) {
          this.save(STORAGE_KEYS.EMPRESAS, filteredEmpresas);

          // Purge associated dummy clientes
          const clientes = this.get<Cliente>(STORAGE_KEYS.CLIENTES);
          if (clientes && clientes.length > 0) {
            const filteredClientes = clientes.filter(c => !deletedIds.has(c.empresaId));
            if (filteredClientes.length !== clientes.length) {
              this.save(STORAGE_KEYS.CLIENTES, filteredClientes);
            }
          }

          // Purge associated dummy equipamentos
          const equipamentos = this.get<Equipamento>(STORAGE_KEYS.EQUIPAMENTOS);
          if (equipamentos && equipamentos.length > 0) {
            const filteredEquipamentos = equipamentos.filter(eq => !deletedIds.has(eq.empresaId));
            if (filteredEquipamentos.length !== equipamentos.length) {
              this.save(STORAGE_KEYS.EQUIPAMENTOS, filteredEquipamentos);
            }
          }
        }
      }
    } catch (purgeErr) {
      console.warn('Error purging blacklisted companies:', purgeErr);
    }

    // Explicit purge of obsolete/duplicate equipment records as requested
    try {
      const PURGE_EQ_IDS = new Set([
        '90633d8a-9aad-4cf1-8356-a4cd0dd8a62b', // CH-28-LN (registo G6 Barcelos sem ano)
        'eq_001',                               // CH-28-LN (registo de teste Porto 2021)
        'eq_003',                               // 16-UA-69 (registo de teste Coimbra)
        'eq_002'                                // 93-TX-72 (registo de teste Prezero)
      ]);

      const eqs = this.get<Equipamento>(STORAGE_KEYS.EQUIPAMENTOS);
      if (eqs && eqs.length > 0) {
        const cleanedEqs = eqs.filter(eq => !PURGE_EQ_IDS.has(eq.id));
        if (cleanedEqs.length !== eqs.length) {
          this.save(STORAGE_KEYS.EQUIPAMENTOS, cleanedEqs);
        }
      }
    } catch (purgeEqErr) {
      console.warn('Error purging duplicate equipment records:', purgeEqErr);
    }

    // Synchronize and heal any existing Folhas in localStorage so tipo matches status
    try {
      const existingFolhas = this.get<FolhaServico>(STORAGE_KEYS.FOLHAS_SERVICO);
      if (existingFolhas && existingFolhas.length > 0) {
        let changed = false;
        const healed = existingFolhas.map(f => {
          let expectedTipo = f.tipo;
          if (f.status.startsWith('AT -') && f.tipo !== 'Assistência Técnica') {
            expectedTipo = 'Assistência Técnica';
            changed = true;
          } else if (f.status.startsWith('OF -') && f.tipo !== 'Oficina') {
            expectedTipo = 'Oficina';
            changed = true;
          } else if (f.status.startsWith('CT -') && f.tipo !== 'Contrato') {
            expectedTipo = 'Contrato';
            changed = true;
          }
          return expectedTipo !== f.tipo ? { ...f, tipo: expectedTipo } : f;
        });
        const of70 = healed.find(f => (f.numero || '').toUpperCase() === 'OF26070');
        if (of70 && (of70.matricula || '').toUpperCase() !== '90-TQ-55') {
          of70.matricula = '90-TQ-55';
          of70.atualizadoEm = new Date().toISOString();
          changed = true;
        }
        if (changed) {
          this.save(STORAGE_KEYS.FOLHAS_SERVICO, healed);
        }
      }
    } catch (e) {
      console.warn('Error healing folhas:', e);
    }

    // Close all historical folhas once as requested by user
    try {
      if (!localStorage.getItem('oficina_hp_encoding_sanitized_v1')) {
        const keysToSanitize = [
          STORAGE_KEYS.EMPRESAS,
          STORAGE_KEYS.CLIENTES,
          STORAGE_KEYS.EQUIPAMENTOS,
          STORAGE_KEYS.FOLHAS_SERVICO,
          STORAGE_KEYS.PROPOSTAS,
          STORAGE_KEYS.PECAS_CATALOGO,
          STORAGE_KEYS.PEDIDOS_PECAS,
          STORAGE_KEYS.GUIAS_ENVIO,
          STORAGE_KEYS.CONTRATOS,
          STORAGE_KEYS.TAREFAS,
          STORAGE_KEYS.VISITAS,
          STORAGE_KEYS.KITS_MANUTENCAO
        ];
        for (const k of keysToSanitize) {
          const items = this.get<any>(k);
          if (Array.isArray(items) && items.length > 0) {
            const cleaned = sanitizeObjectDeep(items);
            if (cleaned !== items) {
              this.save(k, cleaned);
            }
          }
        }
        localStorage.setItem('oficina_hp_encoding_sanitized_v1', 'true');
      }

      if (!localStorage.getItem('oficina_hp_closed_all_v1')) {
        const existingFs = this.get<FolhaServico>(STORAGE_KEYS.FOLHAS_SERVICO);
        if (existingFs && existingFs.length > 0) {
          const updated = existingFs.map(f => ({
            ...f,
            status: 'Concluído' as StatusFolhaServico,
            dataConclusao: f.dataConclusao || f.data || new Date().toISOString().split('T')[0],
            equipamentoFinalizado: 'Sim'
          }));
          this.save(STORAGE_KEYS.FOLHAS_SERVICO, updated);
        }
        localStorage.setItem('oficina_hp_closed_all_v1', 'true');
      }
    } catch (err) {
      console.warn('Error closing all historical folhas:', err);
    }

    // Synchronize latest recorded kms and hours from Folhas de Serviço to Equipamentos
    try {
      const equipamentos = this.get<Equipamento>(STORAGE_KEYS.EQUIPAMENTOS);
      const folhas = this.get<FolhaServico>(STORAGE_KEYS.FOLHAS_SERVICO);

      if (equipamentos && equipamentos.length > 0 && folhas && folhas.length > 0) {
        let eqChanged = false;
        const updatedEqs = equipamentos.map(eq => {
          const matchFolhas = folhas
            .filter(f => (
              (f.equipamentoId && f.equipamentoId === eq.id) ||
              (f.matricula && eq.matricula && f.matricula.trim().toUpperCase() === eq.matricula.trim().toUpperCase())
            ))
            .sort((a, b) => {
              const da = new Date(a.dataConclusao || a.data || a.criadoEm || 0).getTime();
              const dbTime = new Date(b.dataConclusao || b.data || b.criadoEm || 0).getTime();
              return dbTime - da;
            });

          const latestKmsFolha = matchFolhas.find(f => f.kmsAtuais !== undefined && Number(f.kmsAtuais) > 0);
          const latestHorasFolha = matchFolhas.find(f => f.horasAtuais !== undefined && Number(f.horasAtuais) > 0);

          let newKms = eq.kmsAtuais;
          let newHoras = eq.horasAtuais;

          if (latestKmsFolha && Number(latestKmsFolha.kmsAtuais) > (eq.kmsAtuais || 0)) {
            newKms = Number(latestKmsFolha.kmsAtuais);
            eqChanged = true;
          } else if ((eq.kmsAtuais === undefined || eq.kmsAtuais === 0) && latestKmsFolha?.kmsAtuais) {
            newKms = Number(latestKmsFolha.kmsAtuais);
            eqChanged = true;
          }

          if (latestHorasFolha && Number(latestHorasFolha.horasAtuais) > (eq.horasAtuais || 0)) {
            newHoras = Number(latestHorasFolha.horasAtuais);
            eqChanged = true;
          } else if ((eq.horasAtuais === undefined || eq.horasAtuais === 0) && latestHorasFolha?.horasAtuais) {
            newHoras = Number(latestHorasFolha.horasAtuais);
            eqChanged = true;
          }

          return {
            ...eq,
            kmsAtuais: newKms,
            horasAtuais: newHoras
          };
        });

        if (eqChanged) {
          this.save(STORAGE_KEYS.EQUIPAMENTOS, updatedEqs);
        }
      }
    } catch (syncErr) {
      console.warn('Error syncing equip kms/horas:', syncErr);
    }
  },

  exportDatabase(): string {
    const dump = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      empresas: this.get(STORAGE_KEYS.EMPRESAS),
      clientes: this.get(STORAGE_KEYS.CLIENTES),
      equipamentos: this.get(STORAGE_KEYS.EQUIPAMENTOS),
      folhasServico: this.get(STORAGE_KEYS.FOLHAS_SERVICO),
      propostas: this.get(STORAGE_KEYS.PROPOSTAS),
      pecasCatalogo: this.get(STORAGE_KEYS.PECAS_CATALOGO),
      pedidosPecas: this.get(STORAGE_KEYS.PEDIDOS_PECAS),
      guiasEnvio: this.get(STORAGE_KEYS.GUIAS_ENVIO),
      contratos: this.get(STORAGE_KEYS.CONTRATOS),
      tarefas: this.get(STORAGE_KEYS.TAREFAS),
      visitas: this.get(STORAGE_KEYS.VISITAS),
      kitsManutencao: this.get(STORAGE_KEYS.KITS_MANUTENCAO),
      utilizadores: this.get(STORAGE_KEYS.UTILIZADORES),
      convites: this.get(STORAGE_KEYS.CONVITES),
      configuracao: this.getConfig()
    };
    return JSON.stringify(dump, null, 2);
  },

  importDatabase(jsonString: string): boolean {
    try {
      const data = sanitizeObjectDeep(JSON.parse(jsonString));
      if (data.empresas) this.save(STORAGE_KEYS.EMPRESAS, data.empresas);
      if (data.clientes) this.save(STORAGE_KEYS.CLIENTES, data.clientes);
      if (data.equipamentos) this.save(STORAGE_KEYS.EQUIPAMENTOS, data.equipamentos);
      if (data.folhasServico) this.save(STORAGE_KEYS.FOLHAS_SERVICO, data.folhasServico);
      if (data.propostas) this.save(STORAGE_KEYS.PROPOSTAS, data.propostas);
      if (data.pecasCatalogo) this.save(STORAGE_KEYS.PECAS_CATALOGO, data.pecasCatalogo);
      if (data.pedidosPecas) this.save(STORAGE_KEYS.PEDIDOS_PECAS, data.pedidosPecas);
      if (data.guiasEnvio) this.save(STORAGE_KEYS.GUIAS_ENVIO, data.guiasEnvio);
      if (data.contratos) this.save(STORAGE_KEYS.CONTRATOS, data.contratos);
      if (data.tarefas) this.save(STORAGE_KEYS.TAREFAS, data.tarefas);
      if (data.visitas) this.save(STORAGE_KEYS.VISITAS, data.visitas);
      if (data.kitsManutencao) this.save(STORAGE_KEYS.KITS_MANUTENCAO, data.kitsManutencao);
      if (data.utilizadores) this.save(STORAGE_KEYS.UTILIZADORES, data.utilizadores);
      if (data.convites) this.save(STORAGE_KEYS.CONVITES, data.convites);
      if (data.configuracao) this.saveConfig(data.configuracao);
      return true;
    } catch {
      return false;
    }
  },

  generateId(prefix: string = 'id'): string {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 6);
    return `${prefix}_${timestamp}_${random}`;
  },

  generateSequenceNumber(key: string, prefix: string): string {
    const items = this.get<any>(key) || [];
    const currentYear = new Date().getFullYear().toString().slice(-2);

    // Para 2026: manter a numeração sequencial atual sem interrupções
    if (currentYear === '26') {
      let maxSeq = 0;
      const reg26 = new RegExp(`^${prefix}(?:26|2026-?)(\\d+)$`);
      items.forEach(it => {
        const num = it && it.numero ? String(it.numero).trim() : '';
        const m = num.match(reg26);
        if (m) {
          const val = parseInt(m[1], 10);
          if (!isNaN(val) && val > maxSeq) maxSeq = val;
        }
      });
      const next = Math.max(maxSeq, items.length) + 1;
      return `${prefix}26${next.toString().padStart(3, '0')}`;
    }

    // Para anos futuros (2027, 2028, etc.): reset para 001 e contagem estritamente anual (ex: FS27001, FS27002...)
    let maxYearSeq = 0;
    const regYear = new RegExp(`^${prefix}(?:${currentYear}|20${currentYear}-?)(\\d+)$`);
    items.forEach(it => {
      const num = it && it.numero ? String(it.numero).trim() : '';
      const m = num.match(regYear);
      if (m) {
        const val = parseInt(m[1], 10);
        if (!isNaN(val) && val > maxYearSeq) maxYearSeq = val;
      }
    });

    const next = maxYearSeq + 1;
    return `${prefix}${currentYear}${next.toString().padStart(3, '0')}`;
  }
};

export { STORAGE_KEYS };
