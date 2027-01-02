// Imagens e áudios do jogo no link oficial: viajam em assets.js /
// assets-audio-*.js como texto base64 (o envio ao repositório só
// aceita arquivos de texto) e o index.html carrega esses arquivos
// antes do app.js, deixando tudo em globalThis.__MANSAO_ASSETS.
type Assets = { [k: string]: string };
const assets = (globalThis as { __MANSAO_ASSETS?: Assets }).__MANSAO_ASSETS;
const get = (key: string): string => assets?.[key] ?? "";

export const mansaoImg = get("mansao");
export const mapaImg = get("mapa");
export const detetiveImg = get("detetive");
export const campoImg = get("campo");
export const votacaoImg = get("votacao");

// Cômodos separados da arte deitada (peça por peça, editor de cômodos).
export const roomImgs: string[] = Array.from({ length: 12 }, (_, i) => get(`comodo${i}`));

// Os 10 personagens realistas, um de cada personalidade.
export const characterImgs: string[] = Array.from({ length: 10 }, (_, i) => get(`personagem${i}`));

// Áudios com emoção aprovados pelo Yuri (sceneAudio.ts toca um
// pouco mais rápido).
export const audioClips = {
  inicioRodada: get("audioInicioRodada"),
  votacaoFinal: get("audioVotacaoFinal"),
  prisao: get("audioPrisao"),
  pistaEncontrada: get("audioPistaEncontrada"),
  intervencao: get("audioIntervencao"),
  vitoriaDetetive: get("audioVitoriaDetetive"),
  vitoriaAssassino: get("audioVitoriaAssassino"),
  confrontoEmocao: get("audioConfrontoEmocao"),
  interrogacaoEmocao: get("audioInterrogacaoEmocao"),
  eventoEmocao: get("audioEventoEmocao"),
  boasVindasAlegre: get("audioBoasVindasAlegre"),
  boasVindasNarrador1: get("audioBoasVindasNarrador1"),
  boasVindasNarrador2: get("audioBoasVindasNarrador2"),
  boasVindasNarrador3: get("audioBoasVindasNarrador3"),
  alguemIntervindo: get("audioAlguemIntervindo"),
};

// Vozes gravadas dos 15 itens + artes de pista/final (assets-15-*.js).
export const voiceClips: Record<string, string> = {
  "detetive-carta-0": get("voice:detetive-carta-0"),
  "detetive-carta-1": get("voice:detetive-carta-1"),
  "detetive-carta-10": get("voice:detetive-carta-10"),
  "detetive-carta-11": get("voice:detetive-carta-11"),
  "detetive-carta-2": get("voice:detetive-carta-2"),
  "detetive-carta-3": get("voice:detetive-carta-3"),
  "detetive-carta-4": get("voice:detetive-carta-4"),
  "detetive-carta-5": get("voice:detetive-carta-5"),
  "detetive-carta-6": get("voice:detetive-carta-6"),
  "detetive-carta-7": get("voice:detetive-carta-7"),
  "detetive-carta-8": get("voice:detetive-carta-8"),
  "detetive-carta-9": get("voice:detetive-carta-9"),
  "detetive-contar-pista": get("voice:detetive-contar-pista"),
  "detetive-empate-escapou": get("voice:detetive-empate-escapou"),
  "detetive-historia-final": get("voice:detetive-historia-final"),
  "detetive-puxei-carta": get("voice:detetive-puxei-carta"),
  "detetive-senta-olhos": get("voice:detetive-senta-olhos"),
  "homem-final-escapou": get("voice:homem-final-escapou"),
  "homem-final-inocente-preso": get("voice:homem-final-inocente-preso"),
  "homem-final-preso": get("voice:homem-final-preso"),
  "homem-intervencao-0": get("voice:homem-intervencao-0"),
  "homem-intervencao-1": get("voice:homem-intervencao-1"),
  "homem-intervencao-2": get("voice:homem-intervencao-2"),
  "homem-intervencao-3": get("voice:homem-intervencao-3"),
  "homem-intervencao-4": get("voice:homem-intervencao-4"),
  "homem-silencio": get("voice:homem-silencio"),
  "mulher-final-escapou": get("voice:mulher-final-escapou"),
  "mulher-final-inocente-preso": get("voice:mulher-final-inocente-preso"),
  "mulher-final-preso": get("voice:mulher-final-preso"),
  "mulher-intervencao-0": get("voice:mulher-intervencao-0"),
  "mulher-intervencao-1": get("voice:mulher-intervencao-1"),
  "mulher-intervencao-2": get("voice:mulher-intervencao-2"),
  "mulher-intervencao-3": get("voice:mulher-intervencao-3"),
  "mulher-intervencao-4": get("voice:mulher-intervencao-4"),
  "mulher-silencio": get("voice:mulher-silencio"),
  "narrador-clima-esquentou": get("voice:narrador-clima-esquentou"),
  "narrador-comodo-0": get("voice:narrador-comodo-0"),
  "narrador-comodo-1": get("voice:narrador-comodo-1"),
  "narrador-comodo-10": get("voice:narrador-comodo-10"),
  "narrador-comodo-11": get("voice:narrador-comodo-11"),
  "narrador-comodo-2": get("voice:narrador-comodo-2"),
  "narrador-comodo-3": get("voice:narrador-comodo-3"),
  "narrador-comodo-4": get("voice:narrador-comodo-4"),
  "narrador-comodo-5": get("voice:narrador-comodo-5"),
  "narrador-comodo-6": get("voice:narrador-comodo-6"),
  "narrador-comodo-7": get("voice:narrador-comodo-7"),
  "narrador-comodo-8": get("voice:narrador-comodo-8"),
  "narrador-comodo-9": get("voice:narrador-comodo-9"),
  "narrador-discussao": get("voice:narrador-discussao"),
  "narrador-evento-apagao": get("voice:narrador-evento-apagao"),
  "narrador-evento-barulho": get("voice:narrador-evento-barulho"),
  "narrador-evento-bloqueio": get("voice:narrador-evento-bloqueio"),
  "narrador-evento-credmais1": get("voice:narrador-evento-credmais1"),
  "narrador-evento-credmais2": get("voice:narrador-evento-credmais2"),
  "narrador-evento-credmenos1": get("voice:narrador-evento-credmenos1"),
  "narrador-evento-credmenos2": get("voice:narrador-evento-credmenos2"),
  "narrador-evento-desconfianca_geral": get("voice:narrador-evento-desconfianca_geral"),
  "narrador-evento-investigacao_avancada": get("voice:narrador-evento-investigacao_avancada"),
  "narrador-evento-mega_discurso": get("voice:narrador-evento-mega_discurso"),
  "narrador-evento-mudanca_entrevista": get("voice:narrador-evento-mudanca_entrevista"),
  "narrador-evento-nova_testemunha": get("voice:narrador-evento-nova_testemunha"),
  "narrador-evento-ordem_coronel": get("voice:narrador-evento-ordem_coronel"),
  "narrador-evento-panico_geral": get("voice:narrador-evento-panico_geral"),
  "narrador-evento-panico_total": get("voice:narrador-evento-panico_total"),
  "narrador-evento-pista_final": get("voice:narrador-evento-pista_final"),
  "narrador-evento-pista_perdida": get("voice:narrador-evento-pista_perdida"),
  "narrador-evento-porta_trancada": get("voice:narrador-evento-porta_trancada"),
  "narrador-evento-prova_crucial": get("voice:narrador-evento-prova_crucial"),
  "narrador-evento-revelacao_inesperada": get("voice:narrador-evento-revelacao_inesperada"),
  "narrador-evento-reviravolta": get("voice:narrador-evento-reviravolta"),
  "narrador-evento-reviravolta_investigacao": get("voice:narrador-evento-reviravolta_investigacao"),
  "narrador-evento-rumores": get("voice:narrador-evento-rumores"),
  "narrador-evento-sala_escura": get("voice:narrador-evento-sala_escura"),
  "narrador-evento-verdade_mentira": get("voice:narrador-evento-verdade_mentira"),
  "narrador-evento-voto_confianca": get("voice:narrador-evento-voto_confianca"),
  "narrador-jogador-1": get("voice:narrador-jogador-1"),
  "narrador-jogador-2": get("voice:narrador-jogador-2"),
  "narrador-jogador-3": get("voice:narrador-jogador-3"),
  "narrador-jogador-4": get("voice:narrador-jogador-4"),
  "narrador-jogador-5": get("voice:narrador-jogador-5"),
  "narrador-jogador-6": get("voice:narrador-jogador-6"),
  "narrador-jogador-7": get("voice:narrador-jogador-7"),
  "narrador-jogador-8": get("voice:narrador-jogador-8"),
  "narrador-numero-1": get("voice:narrador-numero-1"),
  "narrador-numero-2": get("voice:narrador-numero-2"),
  "narrador-numero-3": get("voice:narrador-numero-3"),
  "narrador-numero-4": get("voice:narrador-numero-4"),
  "narrador-numero-5": get("voice:narrador-numero-5"),
  "narrador-numero-6": get("voice:narrador-numero-6"),
  "narrador-passagem-secreta": get("voice:narrador-passagem-secreta"),
  "narrador-personagem-0": get("voice:narrador-personagem-0"),
  "narrador-personagem-1": get("voice:narrador-personagem-1"),
  "narrador-personagem-2": get("voice:narrador-personagem-2"),
  "narrador-personagem-3": get("voice:narrador-personagem-3"),
  "narrador-personagem-4": get("voice:narrador-personagem-4"),
  "narrador-personagem-5": get("voice:narrador-personagem-5"),
  "narrador-personagem-6": get("voice:narrador-personagem-6"),
  "narrador-personagem-7": get("voice:narrador-personagem-7"),
  "narrador-personagem-8": get("voice:narrador-personagem-8"),
  "narrador-personagem-9": get("voice:narrador-personagem-9"),
  "narrador-pista-0": get("voice:narrador-pista-0"),
  "narrador-pista-1": get("voice:narrador-pista-1"),
  "narrador-pista-2": get("voice:narrador-pista-2"),
  "narrador-pista-3": get("voice:narrador-pista-3"),
  "narrador-pista-4": get("voice:narrador-pista-4"),
  "narrador-pista-5": get("voice:narrador-pista-5"),
  "narrador-pista-6": get("voice:narrador-pista-6"),
  "narrador-pista-7": get("voice:narrador-pista-7"),
  "narrador-pista-8": get("voice:narrador-pista-8"),
  "narrador-pista-encontrada": get("voice:narrador-pista-encontrada"),
  "narrador-role-dados": get("voice:narrador-role-dados"),
  "narrador-tempo-esgotado": get("voice:narrador-tempo-esgotado"),
  "narrador-tirou": get("voice:narrador-tirou"),
};
export const proofArt: Record<string, string> = { objeto: get("pista:objeto"), pegada: get("pista:pegada"), anotacao: get("pista:anotacao"), testemunha: get("pista:testemunha"), dna: get("pista:dna"), fragmento: get("pista:fragmento"), chave: get("pista:chave"), item: get("pista:item"), pista_falsa: get("pista:pista_falsa") };
// Barulho dos dados (Yuri, 02/01/2027): efeito da bandeja que
// ele mandou, só o segundo segundo do vídeo (trecho de 1s a 2s)
// com volume aumentado, em assets-dados.js. O barulho antigo e
// os cliques gerados saíram de vez (2a).
export const diceSound: string = get("dadosBandeja");
export const finalArt = { escapou: get("final:escapou"), preso: get("final:preso"), retrovisor: get("final:retrovisor"), historia: get("final:historia") };
