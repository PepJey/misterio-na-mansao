import { Fragment, useEffect, useRef, useState } from "react";
import { characterImg } from "./characters";
import { personalityLineFor } from "./engine";
import { votacaoImg as votacaoFundo } from "./assets";
import {
  enqueuePresentation, skipPresentationTask, playSceneClipInline,
  speakCharacterPhraseInline, speakSecretPassageInline,
} from "./sceneAudio";
// Limites dos campos da tela (iguais aos do servidor).
const FIELDS = {
  act: { text: { maxLength: 400 }, reason: { maxLength: 280 } },
  spectatorChat: { name: { maxLength: 24, required: true }, text: { maxLength: 400, required: true } },
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type S = any;
// Gênero na tela: nome de robô manda; gente segue a personalidade.
const FEMALE_BOT_NAMES = new Set(["Helena", "Camila", "Marina", "Lívia"]);
const adjS = (name: string | null | undefined, personality: string | null | undefined, masc: string, fem: string) =>
  (FEMALE_BOT_NAMES.has(String(name ?? "")) || String(personality ?? "").startsWith("A ") ? fem : masc);

// ================================================================
// Cenas do jogo (Yuri): títulos grandes animados com a tela
// escurecendo atrás, personagem no canto reagindo a tudo e o
// chat com opção jogadores / quem está assistindo.
// ================================================================

// Título grande com animação nas fontes: cada letra entra
// subindo, uma atrás da outra, como nos prints do Yuri.
export function AnimatedTitle({ text, className }: S) {
  let i = 0;
  return (
    <span className={`animated-title ${className ?? ""}`} aria-label={text}>
      {String(text).split(" ").map((word: string, w: number) => (
        <span key={w} className="animated-title-word" aria-hidden>
          {word.split("").map((ch: string, c: number) => (
            <span key={c} className="animated-title-letter"
              style={{ animationDelay: `${(i++) * 45}ms` }}>{ch}</span>
          ))}
          {" "}
        </span>
      ))}
    </span>
  );
}

// Cena de título: RODADA 1 — ROLEM OS DADOS / ACABOU A
// BRINCADEIRA / VOTAÇÃO FINAL / prisão. Escurece o campo,
// mostra o título animado, narra (quem chama fala) e some
// sozinha — nunca trava a partida.
//
// Carta jogada (Yuri): a carta aparece limpa na tela, só ela,
// sem nada por cima; ritmo pausado — primeiro só a carta,
// depois a explicação com fala e reação, só então o OK
// pequeno. No rebate do confronto, as DUAS cartas lado a lado:
// a que foi jogada e a que rebateu.

// Quem está confrontando (Yuri): os dois personagens frente a
// frente, imagem realista, nome do jogador e personalidade —
// expressão de confronto (aproxima, brilho vermelho/dourado).
export function ConfrontoActors({ actors, small, versus = true }: S) {
  const list = (actors ?? []).filter(Boolean);
  if (list.length < 2) return null;
  return (
    <div className={`confronto-actors ${small ? "confronto-actors-small" : ""}`}
      role="img" aria-label={versus
        ? `Confronto: ${list[0].name}, ${list[0].personality ?? ""}, contra ${list[1].name}, ${list[1].personality ?? ""}`
        : `${list[0].name} usou a carta em ${list[1].name}`}>
      {list.slice(0, 2).map((a: S, i: number) => (
        <Fragment key={i}>
          {i > 0 && (versus
            ? <span className="confronto-vs font-display" aria-hidden>⚔️<small>VS</small></span>
            : <span className="confronto-vs font-display" aria-hidden>🎯<small>EM</small></span>)}
          <figure className={`confronto-actor ${i === 0 ? "confronto-actor-left" : "confronto-actor-right"}`}
            style={{ animationDelay: `${i * 0.35}s`, ["--holo" as string]: a.color }}>
            {/* Holograma (Yuri): a foto do personagem projetada,
                frente a frente com a do outro — translúcida, com
                linhas de projeção, brilho e base de luz. */}
            <span className="confronto-holo">
              {characterImg(a.personality)
                ? <img src={characterImg(a.personality)} alt={`${a.name} — ${a.personality ?? ""}`}
                    className="confronto-actor-img" />
                : <span className="confronto-actor-img confronto-actor-fallback" aria-hidden>🎭</span>}
              <span className="confronto-holo-lines" aria-hidden />
              <span className="confronto-holo-scan" aria-hidden />
            </span>
            <span className="confronto-holo-beam" aria-hidden />
            <span className="confronto-holo-base" aria-hidden />
            <figcaption>
              <strong style={{ color: a.color }}>{a.name}</strong>
              <small>{a.personality ?? ""}</small>
            </figcaption>
          </figure>
        </Fragment>
      ))}
    </div>
  );
}

export function SceneOverlay({ scene, onClose, audioOn = true, priority = false }: S) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const cards: S[] = scene.cards ?? [];
  const [stage, setStage] = useState<"carta" | "explica" | "ok">("carta");
  const taskKey = `cena:${scene.seq}`;
  useEffect(() => {
    const seq = scene.seq;
    const readMs = Math.min(7000, 3200
      + cards.reduce((n: number, c: S) => n + String(c.text ?? "").length, 0) * 36
      + String(scene.story?.outcome ?? "").length * 18);
    const titleMs = scene.text ? Math.min(9000, 4800 + String(scene.text).length * 34) : 4200;
    void enqueuePresentation({
      key: taskKey,
      label: `cena: ${scene.title}`,
      kind: "cena",
      priority,
      expectedMs: cards.length ? 1400 + readMs + 14000 : titleMs + 11000,
      run: async (ctl) => {
        setStage("carta");
        if (!cards.length) {
          // Título (rodada/votação/prisão/interrogação): fica o
          // tempo de ler; votação e abertura da investigação
          // falam DENTRO da própria cena. Reteste 1y: os botões
          // "Interrogar" já estavam liberados sem a fala de
          // abertura do Detetive — agora a cena da investigação
          // toca a narração de abertura (áudio de interrogação
          // que já existia e nunca tocava) até terminar, e só
          // então a cena fecha e os botões liberam. Rodada e
          // prisão seguem só leitura, sem narração nova.
          if (audioOn && !ctl.muted && scene.kind === "votacao") {
            await playSceneClipInline("votacaoFinal", ctl);
            await ctl.sleep(1600);
          } else if (audioOn && !ctl.muted && scene.kind === "interrogacao") {
            await playSceneClipInline("interrogacaoEmocao", ctl);
            await ctl.sleep(1200);
          } else {
            await ctl.sleep(titleMs);
          }
          return true;
        }
        // Carta limpa primeiro, explicação depois, fala dentro
        // da cena e só então fecha — um atrás do outro.
        await ctl.sleep(1400);
        if (ctl.skipped) return false;
        setStage("explica");
        if (audioOn && !ctl.muted) {
          if (scene.confronto || scene.kind === "rebate") {
            await playSceneClipInline("confrontoEmocao", ctl);
          }
          if (!ctl.skipped && scene.interventionPhrase) {
            await speakCharacterPhraseInline(
              scene.interventionBy?.personality ?? cards[0]?.byPersonality,
              scene.interventionPhrase, ctl);
          }
          if (!ctl.skipped && cards.some((c: S) => c.def === "passagem_secreta")) {
            await speakSecretPassageInline(ctl);
          }
          const silencio = cards.find((c: S) => c.def === "silencio");
          if (!ctl.skipped && silencio && scene.interventionPhrase !== "Prefiro ficar em silêncio.") {
            await speakCharacterPhraseInline(
              silencio.targetPersonality, "Prefiro ficar em silêncio.", ctl);
          }
          await ctl.sleep(1800);
        } else {
          await ctl.sleep(readMs + 1200);
        }
        if (ctl.skipped) return false;
        setStage("ok");
        return true;
      },
    }).then(() => closeRef.current(seq));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.seq, scene.kind]);
  if (cards.length) {
    const dupla = cards.length > 1;
    return (
      <div className="card-scene fixed inset-0 z-40" role="dialog" aria-modal="true"
        aria-label={`${scene.title}. ${scene.subtitle}. ${cards.map((c: S) => `${c.byName} usou ${c.name}${c.targetRoomName ? ` para ${c.targetRoomName}` : c.targetName ? ` em ${c.targetName}` : " sem jogador alvo"}${c.target2Name ? ` e em ${c.target2Name}` : ""}. ${c.text}`).join(" ")}`}>
        <div className="card-scene-center">
          <p data-lb="cena:titulo" className="scene-cards-kicker font-display text-sm font-black tracking-[.3em] text-[var(--accent)]">
            {scene.kind === "rebate" ? "⚔️ REBATE — AS DUAS LADO A LADO"
              : scene.confronto ? "⚔️ CONFRONTO NO MESMO CÔMODO"
              : "🎴 CARTA NA MESA"}
            {scene.room ? ` · ${String(scene.room).toUpperCase()}` : ""}
          </p>
          <div data-lb="cena:atores"><ConfrontoActors actors={scene.actors} versus={scene.kind === "rebate" || !!scene.confronto} /></div>
          <div data-lb="cena:carta" className={`scene-cards ${dupla ? "scene-cards-dupla" : ""}`}>
            {cards.map((c: S, i: number) => (
              <Fragment key={`${c.byId}-${c.def}-${i}`}>
                {i > 0 && <span className="scene-vs" aria-hidden>⚔️</span>}
                <div
                  className="layout-event-card card-scene-card scene-played-card card-flip-in"
                  style={{ animationDelay: `${i * 0.4}s` }}>
                  <p className="card-scene-kind">
                    {c.mode === "rebate" ? `${c.byName} rebateu`
                      : c.mode === "resposta" ? `${c.byName} respondeu`
                      : `${c.byName} jogou`}
                    {c.kind === "acao-resposta" ? " · ⚔️🛡️" : " · ⚔️"}
                  </p>
                  <h2 className="card-scene-name">{c.name}</h2>
                  <p className="card-scene-target">
                    {c.targetRoomName
                      ? <>🚪 cômodo escolhido: <strong>{c.targetRoomName}</strong></>
                      : c.targetName
                        ? <>🎯 em <strong>{c.targetName}</strong>{c.target2Name ? <> e em <strong>{c.target2Name}</strong></> : null}</>
                        : "🎯 sem jogador alvo"}
                  </p>
                  <div className={`card-scene-explain ${stage === "carta" ? "is-waiting" : "is-shown"}`}
                    aria-hidden={stage === "carta"}>
                    <p className="card-scene-text">{c.text}</p>
                  </div>
                </div>
              </Fragment>
            ))}
          </div>
          {scene.story && stage !== "carta" && (
            <div data-lb="cena:historia" className="card-scene-story" role="status">
              <p className="card-scene-story-kicker">📖 Cena {scene.story.sceneNo} da história — entrou no bate-papo</p>
              {scene.story.actor?.quote && (
                <p><strong style={{ color: scene.story.actor.color }}>{scene.story.actor.name}</strong>
                  {scene.story.actor.personality ? <span className="card-scene-story-personality"> · {scene.story.actor.personality}</span> : null}
                  : “{scene.story.actor.quote}”</p>
              )}
              {scene.story.target?.quote && (
                <p><strong style={{ color: scene.story.target.color }}>{scene.story.target.name} reagiu</strong>
                  {scene.story.target.personality ? <span className="card-scene-story-personality"> · {scene.story.target.personality}</span> : null}
                  : “{scene.story.target.quote}”</p>
              )}
              {scene.story.outcome && <p className="card-scene-story-outcome">Resultado: {scene.story.outcome}</p>}
            </div>
          )}
          <div data-lb="cena:botoes" className="card-scene-actions" aria-hidden={stage === "carta"}>
            {stage !== "carta" && (
              <button type="button" onClick={() => skipPresentationTask(taskKey)} aria-label="OK, voltar à mesa"
                className="card-scene-ok">
                OK
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="scene-overlay fixed inset-0 z-40 flex flex-col items-center justify-center px-5 text-center"
      role="dialog" aria-label={`${scene.title}. ${scene.subtitle}`}>
      <div data-lb="cena:titulo" className="scene-overlay-head">
      <p className="scene-overlay-kicker font-display text-sm font-black tracking-[.35em] text-[var(--accent)]">
        {scene.kind === "rodada" ? "🕯️ A MANSÃO ACORDA"
          : scene.kind === "interrogacao" ? "🕵️ SALA DE INTERROGAÇÃO"
          : scene.kind === "votacao" ? "🗳️ A MESA DECIDE"
          : scene.kind === "prisao" ? "⛓️ VOZ DE PRISÃO"
          : "🎴 CARTA NA MESA"}
      </p>
      <h2 className="scene-overlay-title font-display font-black leading-[1.04] text-[#f5ecd2]">
        <AnimatedTitle text={scene.title} />
      </h2>
      <p className="scene-overlay-subtitle font-display font-black tracking-wide text-[var(--accent)]">
        <AnimatedTitle text={scene.subtitle} />
      </p>
      {scene.text && (
        <p className="scene-overlay-text mt-3 max-w-xl text-lg italic leading-snug text-[#efe3c8]">{scene.text}</p>
      )}
      </div>
      <div data-lb="cena:botoes">
      <button type="button" onClick={() => skipPresentationTask(taskKey)} aria-label="OK, voltar à mesa"
        className="scene-overlay-btn card-scene-ok mt-6">
        OK
      </button>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------
// Personagem no canto reagindo a tudo (Yuri): mais credibilidade,
// mais alegre e confiante; credibilidade baixa, roendo as unhas;
// dados, pensativo com as mãos ("meu Deus"); confronto, evento,
// pista, prisão e vitória mudam a expressão — cada personalidade
// reage do seu jeito (faxineira, cozinheiro e todos os outros).
type Mood = "alegre" | "confiante" | "neutro" | "pensativo" | "nervoso" | "assustado" | "triste" | "preso" | "vitoria";

const FLAVOR: Record<string, Partial<Record<string, string>>> = {
  "O Cozinheiro da Casa": {
    dados: "Meu Deus, essa coisa… segura esse dado!",
    confronto: "Sai da minha cozinha! Quer dizer… do meu caminho!",
    pista: "Isso aqui tem cheiro de pista boa!",
    evento: "Meu Deus, agora o caldo entornou de vez…",
    credBaixa: "Ai, ai… vou roer a unha igual roo osso de frango.",
    credAlta: "Hoje o banquete é meu. Confia no cozinheiro!",
    interrogacao: "Eu só estava temperando, Detetive. Juro pela panela!",
    prisao: "Preso? E quem vai fazer o jantar, meu Deus?",
    vitoria: "Servido! O cozinheiro sempre sabe o segredo da casa.",
  },
  "A Faxineira Observadora": {
    dados: "Rola logo, que eu já varri esse chão três vezes.",
    confronto: "Eu vi onde você pisou. Não adianta disfarçar.",
    pista: "Isso não estava aqui ontem. Eu limpei esse canto!",
    evento: "Pronto, sujaram a casa toda de novo…",
    credBaixa: "Ai, minha nossa… será que vão me culpar pela bagunça?",
    credAlta: "Casa limpa, consciência limpa. Podem olhar!",
    interrogacao: "Detetive, eu só limpo. Mas eu vejo tudo, viu?",
    prisao: "Presa eu? Quem vai limpar essa mansão agora?",
    vitoria: "Eu disse que tinha visto. Faxineira sempre vê.",
  },
  "A Viúva Elegante": {
    dados: "Que a sorte seja elegante comigo…",
    confronto: "Não se aproxime. O luto não me fez fraca.",
    pista: "Interessante… isso muda tudo, queridos.",
    evento: "Mais um drama nesta casa. Que surpresa.",
    credBaixa: "Não… não vou perder tudo de novo.",
    credAlta: "O luto me ensinou a observar. E eu estou vencendo.",
    interrogacao: "Pergunte, Detetive. Não tenho nada a esconder.",
    prisao: "Isso é um ultraje. Vocês vão se arrepender.",
    vitoria: "Como eu disse: em silêncio, eu observava tudo.",
  },
  "O Mordomo Fiel": {
    dados: "Com licença… que venha um número decente.",
    confronto: "Senhor, por favor. A casa exige compostura.",
    pista: "A casa falou. E eu escutei.",
    evento: "Como o senhor desejar… infelizmente.",
    credBaixa: "Décadas servindo para acabar assim?",
    credAlta: "A casa confia em mim. Sempre confiou.",
    interrogacao: "Estou à disposição, Detetive. Como sempre estive.",
    prisao: "Se é a vontade da casa… eu aceito.",
    vitoria: "A casa fala. Eu apenas escutei até o fim.",
  },
  "A Jornalista Curiosa": {
    dados: "Isso vai dar manchete, anota aí!",
    confronto: "Conta tudo! Quem, onde, quando?",
    pista: "EXCLUSIVO! Achei a pista, Brasil!",
    evento: "Plantão urgente na mansão, pessoal!",
    credBaixa: "Minha credibilidade… digo, a minha, despencando!",
    credAlta: "A imprensa sempre descobre. Sempre.",
    interrogacao: "Detetive, posso gravar? É para a matéria.",
    prisao: "Censura! Vou escrever tudo da cadeia!",
    vitoria: "Manchete pronta: jornalista desmascara assassino!",
  },
  "O Médico da Família": {
    dados: "Respirem. Vamos aos fatos… e ao dado.",
    confronto: "Calma. Ninguém precisa se machucar aqui.",
    pista: "Isso é um sintoma claro do que aconteceu.",
    evento: "Quadro clínico da casa: piorando.",
    credBaixa: "Meu pulso… digo, a situação está crítica.",
    credAlta: "Diagnóstico: estou muito bem, obrigado.",
    interrogacao: "Pode perguntar, Detetive. Sem anestesia.",
    prisao: "Preso? E os pacientes desta casa?",
    vitoria: "Caso tratado. Paciente: a verdade.",
  },
  "O Herdeiro Arrogante": {
    dados: "Um seis, obviamente. Eu mereço.",
    confronto: "Você sabe com quem está falando?!",
    pista: "Na MINHA mansão, eu acho o que eu quiser.",
    evento: "Isso não aconteceria se a casa já fosse minha.",
    credBaixa: "Não, não, não! A herança é minha!",
    credAlta: "Naturalmente. A mansão já tem dono.",
    interrogacao: "Detetive, fale com meu advogado.",
    prisao: "Prender o herdeiro? Vocês enlouqueceram?!",
    vitoria: "Eu avisei. A mansão sempre foi minha.",
  },
  "A Governanta Silenciosa": {
    dados: "…",
    confronto: "Eu só cuido da casa. Só isso.",
    pista: "As chaves passam por mim. Eu sei onde estava.",
    evento: "A casa muda. Eu percebo.",
    credBaixa: "…eu não fiz nada. Nada.",
    credAlta: "Quem vê tudo não precisa falar muito.",
    interrogacao: "Pergunte. Eu respondo o necessário.",
    prisao: "…as chaves ficam com quem, então?",
    vitoria: "Eu vi. Eu sempre vi.",
  },
  "O Padre Visitante": {
    dados: "Que a verdade nos liberte… e o dado ajude.",
    confronto: "Filhos, violência não resolve mistério.",
    pista: "Uma luz no meio das trevas desta casa.",
    evento: "Senhor, dai-nos paciência nesta noite.",
    credBaixa: "Minha fé está firme, mas as mãos tremem…",
    credAlta: "A verdade caminha com quem tem fé.",
    interrogacao: "Detetive, minha consciência está limpa.",
    prisao: "Se for a vontade de Deus… eu aceito.",
    vitoria: "A verdade libertou esta casa. Amém.",
  },
  "A Atriz Famosa": {
    dados: "Luzes, câmera… dado!",
    confronto: "Queridos, isso é melhor que teatro!",
    pista: "Uma pista! O público vai à loucura!",
    evento: "Drama! Tragédia! Adoro.",
    credBaixa: "Não chorem por mim… quer dizer, chorem sim.",
    credAlta: "A estrela da mansão sou eu, obviamente.",
    interrogacao: "Detetive, quer um autógrafo antes?",
    prisao: "Presa em cena?! Que final dramático!",
    vitoria: "E o prêmio de melhor atuação vai para… eu!",
  },
  "A Herdeira Rebelde": {
    dados: "Bora, dado. Sem regras hoje.",
    confronto: "Não nasci para obedecer ninguém!",
    pista: "Achei! E nem precisei pedir licença.",
    evento: "A família vai surtar. Adoro.",
    credBaixa: "Tá, tá… talvez eu tenha exagerado.",
    credAlta: "Rebelde e por cima. Como sempre.",
    interrogacao: "Pergunta logo, Detetive. Sem sermão.",
    prisao: "Presa por ser livre? Clássico dessa família.",
    vitoria: "Fugi das regras e ainda ganhei. Chupa, família.",
  },
  "O Sobrinho Ambicioso": {
    dados: "Um número alto me coloca na frente…",
    confronto: "Sai da frente. A herança não espera.",
    pista: "Isso vale ouro. Literalmente, talvez.",
    evento: "Cada crise é uma oportunidade, dizem.",
    credBaixa: "Não posso perder tudo agora. Não posso!",
    credAlta: "Eu só quero o que é justo. Tudo.",
    interrogacao: "Detetive, eu colaboro. Por um preço justo.",
    prisao: "Preso?! E o testamento, como fica?",
    vitoria: "Justiça feita. E a herança, encaminhada.",
  },
  "A Cantora de Ópera": {
    dados: "Ah, o destino canta em números!",
    confronto: "Não ouse desafinar comigo!",
    pista: "Uma pista! Que ária maravilhosa!",
    evento: "Tragédia! Eu a conheço bem, ah!",
    credBaixa: "Minha voz… minha fama… tudo ruindo!",
    credAlta: "A diva da mansão em seu melhor ato!",
    interrogacao: "Pergunte, Detetive. Respondo em dó maior.",
    prisao: "Presa?! Nem a ópera tem final tão cruel!",
    vitoria: "Bravo! A verdade fez sua grande estreia!",
  },
  "O Jardineiro Calado": {
    dados: "As plantas esperam. O dado também.",
    confronto: "Gente mente. Planta, não.",
    pista: "A terra guardou isso. Eu achei.",
    evento: "Tempestade na casa. No jardim, calma.",
    credBaixa: "…não fui eu. Pergunta pras plantas.",
    credAlta: "Quem cuida da raiz não cai com o vento.",
    interrogacao: "Eu estava no pátio, Detetive. Como sempre.",
    prisao: "E quem rega a estufa agora?",
    vitoria: "A verdade floresceu. Eu sabia.",
  },
  "O Detetive": {
    dados: "Os dados também contam histórias.",
    confronto: "Ninguém sai da mansão até eu saber a verdade.",
    pista: "Mais uma peça. O quebra-cabeça fecha.",
    evento: "Interessante. Muito interessante.",
    credBaixa: "A mesa está escorregando das minhas mãos…",
    credAlta: "O caso está quase fechado. Quase.",
    interrogacao: "Olhe nos meus olhos e responda.",
    prisao: "Preso. A lei é a lei, mesmo nesta casa.",
    vitoria: "Caso encerrado. A mansão pode dormir.",
  },
};

FLAVOR["A Detetive"] = FLAVOR["O Detetive"] as Record<string, string>;

const GENERIC: Record<string, string> = {
  dados: "Meu Deus, que dado é esse que vem aí…",
  confronto: "Ei! Calma aí, a gente resolve nos dados!",
  pista: "Achei! Desbloqueei a pista!",
  evento: "Eita. Isso muda tudo na mesa…",
  credBaixa: "Ai, ai… estou roendo as unhas aqui.",
  credAlta: "Estou confiante. Podem vir!",
  interrogacao: "Detetive, eu juro que não fiz nada!",
  prisao: "Preso?! Não pode ser…",
  vitoria: "Venci! Eu sabia!",
  neutro: "Observando a mesa…",
};

const lineFor = (personality: string | null, key: string) =>
  (personality && FLAVOR[personality]?.[key])
  || (["carta", "alvo", "rebate", "voto"].includes(key)
    ? personalityLineFor(personality, key, String(personality ?? "").length)
    : GENERIC[key] || GENERIC.neutro);

// Rosto expressivo desenhado: sobrancelha, olhos, boca e mãos
// mudam com o humor — alegre/confiante, pensativo com as mãos na
// cabeça, nervoso roendo as unhas, assustado, preso, vitória.
const MOOD_BADGE: Record<string, string> = {
  alegre: "😄", confiante: "😎", neutro: "🙂", pensativo: "🤔",
  nervoso: "😬", assustado: "😱", triste: "😢", preso: "⛓️", vitoria: "🏆",
};
const MOOD_FEM: Record<string, string> = {
  nervoso: "nervosa", assustado: "assustada", preso: "presa",
  pensativo: "pensativa", neutro: "neutra",
};
const moodLabel = (player: S, mood: string) => {
  const female = ["Helena", "Camila", "Marina", "Lívia"].includes(String(player?.name ?? ""))
    || String(player?.personality ?? "").startsWith("A ");
  return female ? (MOOD_FEM[mood] ?? mood) : mood;
};

export function CharacterFace({ player, mood, size = 76 }: S) {
  const img = characterImg(player?.personality);
  if (img) {
    // Retrato realista da personalidade + expressão do momento
    // (Yuri): credibilidade alta alegre/confiante, baixa nervoso
    // roendo as unhas, confronto/dado/evento/prisão/vitória —
    // badge, animação e brilho mudam com o humor, e a fala do
    // canto é de cada personagem do seu jeito.
    return (
      <span className={`character-portrait character-face character-face-${mood}`}
        style={{ width: size, height: size, borderColor: player?.color ?? "#c9a227" }}
        role="img" aria-label={`${player?.name ?? ""}, ${player?.personality ?? ""}, ${moodLabel(player, mood)}`}>
        <img src={img} alt="" className="character-portrait-img" />
        <span className="character-mood-badge" aria-hidden>{MOOD_BADGE[mood] ?? "🙂"}</span>
        {mood === "preso" && <span className="character-bars" aria-hidden />}
      </span>
    );
  }
  const color = player?.color ?? "#c9a227";
  const icon = player?.personalityInfo?.icon ?? "🎭";
  const skin = ["#f2c79b", "#e0ac7e", "#c98a5e", "#a96b42", "#8a5433"][
    Math.abs([...String(player?.name ?? "x")].reduce((a, c) => a + c.charCodeAt(0), 0)) % 5];
  const brows: Record<string, [string, string]> = {
    alegre: ["M28 34 Q34 30 40 34", "M60 34 Q66 30 72 34"],
    vitoria: ["M28 32 Q34 28 40 32", "M60 32 Q66 28 72 32"],
    confiante: ["M28 35 L40 33", "M60 33 L72 35"],
    neutro: ["M28 35 L40 35", "M60 35 L72 35"],
    pensativo: ["M28 32 Q34 29 40 33", "M60 36 L72 34"],
    nervoso: ["M28 31 L40 36", "M60 36 L72 31"],
    assustado: ["M28 30 Q34 27 40 30", "M60 30 Q66 27 72 30"],
    triste: ["M28 36 L40 31", "M60 31 L72 36"],
    preso: ["M28 36 L40 32", "M60 32 L72 36"],
  };
  const mouth: Record<string, string> = {
    alegre: "M38 62 Q50 74 62 62",
    vitoria: "M36 60 Q50 76 64 60",
    confiante: "M40 64 Q52 70 62 61",
    neutro: "M41 65 L59 65",
    pensativo: "M43 67 Q50 64 57 67",
    nervoso: "M42 66 Q46 63 50 66 Q54 69 58 66",
    assustado: "M45 64 Q50 59 55 64 Q50 72 45 64",
    triste: "M40 70 Q50 62 60 70",
    preso: "M41 69 Q50 64 59 69",
  };
  const wide = mood === "assustado" || mood === "nervoso";
  const happyEyes = mood === "alegre" || mood === "vitoria";
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden
      className={`character-face character-face-${mood}`}>
      {/* corpo / roupa na cor do jogador */}
      <path d="M18 100 Q22 78 50 76 Q78 78 82 100 Z" fill={color} stroke="rgba(0,0,0,.45)" strokeWidth="2" />
      <path d="M42 78 L50 88 L58 78 L54 76 L46 76 Z" fill="#f5ecd2" opacity=".9" />
      {/* mãos: pensativo na cabeça, nervoso roendo unha, vitória pra cima */}
      {mood === "pensativo" && (
        <g fill={skin} stroke="rgba(0,0,0,.4)" strokeWidth="1.6">
          <circle cx="24" cy="34" r="8" /><circle cx="76" cy="34" r="8" />
        </g>
      )}
      {mood === "vitoria" && (
        <g fill={skin} stroke="rgba(0,0,0,.4)" strokeWidth="1.6">
          <circle cx="14" cy="52" r="7" /><circle cx="86" cy="52" r="7" />
        </g>
      )}
      {/* cabeça */}
      <circle cx="50" cy="48" r="27" fill={skin} stroke="rgba(0,0,0,.45)" strokeWidth="2" />
      <path d="M23 44 Q26 20 50 20 Q74 20 77 44 Q66 30 50 31 Q34 30 23 44 Z" fill="#2b1d12" />
      <text x="50" y="24" textAnchor="middle" fontSize="15">{icon}</text>
      <path d={(brows[mood] ?? brows.neutro)?.[0] ?? ""} fill="none" stroke="#2b1d12" strokeWidth="3" strokeLinecap="round" />
      <path d={(brows[mood] ?? brows.neutro)?.[1] ?? ""} fill="none" stroke="#2b1d12" strokeWidth="3" strokeLinecap="round" />
      {happyEyes ? (
        <g fill="none" stroke="#241a08" strokeWidth="3" strokeLinecap="round">
          <path d="M29 46 Q34 41 39 46" /><path d="M61 46 Q66 41 71 46" />
        </g>
      ) : (
        <g fill="#241a08">
          <ellipse cx="34" cy="46" rx={wide ? 4.6 : 3.4} ry={wide ? 5.6 : 4.2} />
          <ellipse cx="66" cy="46" rx={wide ? 4.6 : 3.4} ry={wide ? 5.6 : 4.2} />
          <circle cx="35.4" cy="44.4" r="1.2" fill="#fff" />
          <circle cx="67.4" cy="44.4" r="1.2" fill="#fff" />
        </g>
      )}
      {(mood === "alegre" || mood === "vitoria") && (
        <g fill="#e88" opacity=".55"><circle cx="30" cy="58" r="5" /><circle cx="70" cy="58" r="5" /></g>
      )}
      <path d={mouth[mood] ?? mouth.neutro} fill={mood === "assustado" ? "#5a2018" : "none"}
        stroke="#7a3b2a" strokeWidth="3" strokeLinecap="round" />
      {mood === "nervoso" && (
        <g className="character-nail">
          <circle cx="58" cy="66" r="7" fill={skin} stroke="rgba(0,0,0,.4)" strokeWidth="1.6" />
          <path d="M54 61 L54 55 M58 60 L58 54 M62 61 L62 55" stroke={skin} strokeWidth="3.4" strokeLinecap="round" />
        </g>
      )}
      {mood === "preso" && (
        <g stroke="#9aa3ad" strokeWidth="3.4" strokeLinecap="round" opacity=".9">
          <path d="M28 18 L28 84 M50 14 L50 88 M72 18 L72 84" />
        </g>
      )}
    </svg>
  );
}

function baseMood(st: S, player: S): { mood: Mood; key: string } {
  if (!player) return { mood: "neutro", key: "neutro" };
  if (st.phase === "fim") {
    if (st.arrestedId === player.id) return { mood: "preso", key: "prisao" };
    return { mood: "vitoria", key: "vitoria" };
  }
  if (player.jailed) return { mood: "preso", key: "prisao" };
  if (player.cred === null || player.cred === undefined) return { mood: "confiante", key: "credAlta" };
  const creds = st.players.filter((p: S) => p.cred !== null).map((p: S) => p.cred);
  const lowest = Math.min(...creds);
  if (player.cred <= 3 || (player.cred === lowest && creds.length > 1 && player.cred <= 4))
    return { mood: "nervoso", key: "credBaixa" };
  if (player.cred >= 8) return { mood: "alegre", key: "credAlta" };
  if (player.cred >= 6) return { mood: "confiante", key: "credAlta" };
  return { mood: "neutro", key: "neutro" };
}

// Personagem no canto da tela, reagindo a cada coisa que acontece.
export function CharacterCorner({ st, player, tv, inline }: S) {
  const [reaction, setReaction] = useState<S>(null);
  const [minimized, setMinimized] = useState(false);
  const seen = useRef<{ dice: number; event: number; scene: number; phase: string; cred: number | null }>(
    { dice: st.lastDice?.seq ?? 0, event: st.lastEvent?.seq ?? 0, scene: st.lastScene?.seq ?? 0, phase: st.phase, cred: player?.cred ?? null });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const react = (mood: Mood, key: string) => {
    setReaction({ mood, line: player?.silenced ? "Prefiro ficar em silêncio." : lineFor(player?.personality, key), at: Date.now() });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setReaction(null), 7000);
  };
  const reactLine = (mood: Mood, line: string) => {
    setReaction({ mood, line, at: Date.now() });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setReaction(null), 8000);
  };

  useEffect(() => {
    const d = st.lastDice;
    if (d && d.seq > seen.current.dice) {
      seen.current.dice = d.seq;
      const mine = (d.rolls ?? []).some((r: S) => String(r.name).startsWith(player?.name ?? "\u0000"));
      if (d.kind === "confronto") react(mine && d.winnerName === player?.name ? "alegre" : "assustado", "confronto");
      else if (d.kind === "pista") react(d.proof?.unlocked ? "alegre" : "pensativo", d.proof?.unlocked ? "pista" : "dados");
      else if (mine) react(d.winnerName === player?.name ? "confiante" : "pensativo", "dados");
      else react("pensativo", "dados");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.lastDice?.seq]);
  useEffect(() => {
    const scene = st.lastScene;
    if (scene && scene.seq > seen.current.scene) {
      seen.current.scene = scene.seq;
      const story = scene.story;
      if (story?.actor?.id === player?.id && story.actor.quote) reactLine("confiante", story.actor.quote);
      else if (story?.target?.id === player?.id && story.target.quote) reactLine("assustado", story.target.quote);
      else if (scene.cards?.length) react(scene.confronto || scene.kind === "rebate" ? "assustado" : "pensativo",
        scene.confronto || scene.kind === "rebate" ? "confronto" : "carta");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.lastScene?.seq]);
  useEffect(() => {
    const ev = st.lastEvent;
    if (ev && ev.seq > seen.current.event) {
      seen.current.event = ev.seq;
      react("assustado", "evento");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.lastEvent?.seq]);
  useEffect(() => {
    if (st.phase !== seen.current.phase) {
      seen.current.phase = st.phase;
      if (st.phase === "interrogacao") react("nervoso", "interrogacao");
      else if (st.phase === "votacao" || st.phase === "votacaoEvento") react("assustado", "evento");
      else if (st.phase === "fim") react(st.arrestedId === player?.id ? "preso" : "vitoria",
        st.arrestedId === player?.id ? "prisao" : "vitoria");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.phase]);
  useEffect(() => {
    const cred = player?.cred ?? null;
    if (cred !== null && seen.current.cred !== null && cred !== seen.current.cred) {
      react(cred > (seen.current.cred as number) ? "alegre" : "nervoso",
        cred > (seen.current.cred as number) ? "credAlta" : "credBaixa");
    }
    seen.current.cred = cred;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player?.cred]);

  if (!player) return null;
  const base = baseMood(st, player);
  const mood: Mood = reaction?.mood ?? base.mood;
  const line = player.silenced ? "Prefiro ficar em silêncio." : (reaction?.line ?? lineFor(player.personality, base.key));
  if (minimized) {
    return (
      <button type="button" onClick={() => setMinimized(false)}
        aria-label={`Mostrar ${player.name} reagindo no canto`}
        className={`character-corner character-corner-min ${inline ? "character-corner-inline" : ""}`}>
        <CharacterFace player={player} mood={mood} size={44} />
      </button>
    );
  }
  return (
    <div className={`character-corner ${tv ? "character-corner-tv" : ""} ${inline ? "character-corner-inline" : ""}`}
      aria-label={`${player.name}, ${player.personality ?? ""}, reagindo: ${line}`}>
      {(!inline || reaction) && (
        <p key={reaction?.at ?? "base"} className="character-bubble" role="status">{line}</p>
      )}
      <button type="button" onClick={() => setMinimized(true)}
        aria-label={`Minimizar ${player.name} no canto`}
        className="character-corner-btn">
        <CharacterFace player={player} mood={mood} size={inline ? 92 : tv ? 96 : 78} />
        <span className="character-corner-name" style={{ color: player.color }}>
          {player.name}
          <small>{player.personality ?? ""}{player.cred !== null && player.cred !== undefined ? ` · ⭐ ${player.cred}` : " · Detetive"}</small>
        </span>
      </button>
    </div>
  );
}

// Frases do Detetive aparecendo uma por uma na tela, com animação,
// uma por uma, com a pressão subindo.
export function DetectivePhrases({ phrases, aggression, tv, speakKey }: S) {
  const [shown, setShown] = useState(1);
  useEffect(() => {
    setShown(1);
    const timers = (phrases ?? []).map((_: S, i: number) =>
      setTimeout(() => setShown(i + 1), 950 * i));
    return () => timers.forEach(clearTimeout);
  }, [speakKey, phrases]);
  return (
    <div className={`detective-phrases ${aggression >= 3 ? "detective-phrases-angry" : ""}`}>
      {(phrases ?? []).slice(0, shown).map((phrase: string, i: number) => (
        <p key={`${speakKey}-${i}`}
          className={`detective-phrase ${i === shown - 1 ? "detective-phrase-now" : ""} ${tv ? "detective-phrase-tv" : ""}`}>
          “{phrase}”
        </p>
      ))}
    </div>
  );
}

// Bate-papo da história (Yuri): conforme as cartas são jogadas,
// cada uma vira uma cena escrita aqui — quem usou, em quem, o que
// aconteceu, fala com personalidade e reação do alvo — e os
// jogadores respondem interpretando o personagem, porque continua
// sendo um RPG. A outra aba é quem está assistindo pela TV.
function StoryPersonChip({ person, label }: S) {
  if (!person) return null;
  const img = characterImg(person.personality);
  return (
    <span className="story-person">
      {img
        ? <img src={img} alt={`${person.name} — ${person.personality ?? ""}`} className="story-person-img" />
        : <span className="story-person-img story-person-fallback" aria-hidden>🎭</span>}
      <span className="story-person-text">
        <strong style={{ color: person.color }}>{person.name}</strong>
        <small>{label}{person.personality ? ` · ${person.personality}` : ""}</small>
      </span>
    </span>
  );
}

export function ChatTabs({ st, mode, busy, onSendPlayer, onSendSpectator }: S) {
  const [tab, setTab] = useState<"jogadores" | "espectadores">(mode === "tv" ? "espectadores" : "jogadores");
  const [playerText, setPlayerText] = useState("");
  const [replyTo, setReplyTo] = useState<S>(null);
  const [specText, setSpecText] = useState("");
  const [specName, setSpecName] = useState(() => {
    try { return localStorage.getItem("mansao-espectador-nome") ?? ""; } catch { return ""; }
  });
  const [specError, setSpecError] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const players = st.chat ?? [];
  const spectators = st.spectatorChat ?? [];
  const storyScenes = players.filter((m: S) => m.kind === "historia");
  const latestScene = storyScenes[storyScenes.length - 1] ?? null;
  const me = st.me ?? null;
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); },
    [players.length, spectators.length, tab]);

  const sendPlayer = () => {
    if (!playerText.trim()) return;
    onSendPlayer?.({ text: playerText.trim(), replyToSeq: replyTo?.seq ?? undefined });
    setPlayerText("");
    setReplyTo(null);
  };
  const interpret = (scene: S, starter = "") => {
    setReplyTo(scene);
    // Acusar/Defender/Provocar sempre preenchem a caixa na hora
    // (pancada 1o: Provocar com texto já escrito não fazia nada
    // visível). A fala do personagem entra na frente do rascunho.
    if (starter) setPlayerText((cur) => {
      const draft = cur.trim();
      return draft && !draft.startsWith(starter.trim()) ? `${starter}${draft}` : starter;
    });
    setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 60);
  };
  const starterFor = (kind: string, scene?: S) => {
    if (kind === "acusar") return "Eu acuso: ";
    if (kind === "defender") return "Eu me defendo: ";
    if (kind === "provocar") {
      const moment = scene?.target?.id === me?.id ? "alvo" : "carta";
      return `${personalityLineFor(me?.personality, moment, scene?.seq ?? 1)} `;
    }
    return "";
  };
  const sendSpec = async () => {
    setSpecError("");
    if (!specName.trim()) { setSpecError("Escreva seu nome para conversar assistindo."); return; }
    if (!specText.trim()) { setSpecError("Escreva alguma coisa para a arquibancada."); return; }
    try { localStorage.setItem("mansao-espectador-nome", specName.trim()); } catch { /* ignore */ }
    setSending(true);
    try {
      const res = await onSendSpectator?.(specName.trim(), specText.trim());
      if (res && res.ok === false) setSpecError(res.error ?? "Não deu para enviar agora.");
      else setSpecText("");
    } catch {
      setSpecError("Não deu para enviar agora. Confira se a mesa está aberta.");
    } finally { setSending(false); }
  };

  return (
    <div className="chat-tabs">
      <div className="chat-tabs-head" role="tablist" aria-label="Escolher conversa: história e mesa ou quem está assistindo">
        <button type="button" role="tab" aria-selected={tab === "jogadores"}
          onClick={() => setTab("jogadores")}
          className={`chat-tab ${tab === "jogadores" ? "chat-tab-on" : ""}`}>
          📖 História e mesa{storyScenes.length ? ` (${storyScenes.length} cena${storyScenes.length > 1 ? "s" : ""})` : ""}
        </button>
        <button type="button" role="tab" aria-selected={tab === "espectadores"}
          onClick={() => setTab("espectadores")}
          className={`chat-tab ${tab === "espectadores" ? "chat-tab-on" : ""}`}>
          👀 Quem está assistindo{spectators.length ? ` (${spectators.length})` : ""}
        </button>
      </div>
      {tab === "jogadores" && (
        <div className="story-progress" role="status">
          <strong>📖 História da mansão</strong>
          <span>{storyScenes.length
            ? `${storyScenes.length} cena(s) escrita(s) pelas cartas e pela mesa${latestScene ? ` · última: ${latestScene.title}` : ""}`
            : "A primeira carta jogada escreve a primeira cena aqui."}</span>
        </div>
      )}
      <div className="chat-tabs-list">
        {tab === "jogadores" ? (
          <>
            {players.length === 0 && (
              <p className="italic text-[var(--dim)]">A mansão está em silêncio… por enquanto. Quando a partida começar e as cartas caírem na mesa, a história nasce aqui, cena por cena.</p>
            )}
            {players.map((m: S) => {
              if (m.kind === "historia") {
                return (
                  <article key={m.seq} className="story-scene" aria-label={`Cena ${m.sceneNo} da história: ${m.title}`}>
                    <p className="story-scene-kicker">
                      📖 {m.chapter} · Cena {m.sceneNo} · rodada {m.round}
                      {m.room ? ` · ${m.room}` : ""}
                      {m.card ? ` · 🎴 ${m.card.name}` : ""}
                    </p>
                    <h3 className="story-scene-title">{m.title}</h3>
                    {(m.actor || m.target) && (
                      <div className="story-people">
                        <StoryPersonChip person={m.actor} label="jogou / conduziu" />
                        {m.target && <span className="story-arrow" aria-hidden>{m.confronto ? "⚔️" : "🎯"}</span>}
                        <StoryPersonChip person={m.target} label="em quem foi / reagiu" />
                        {m.target2 && <StoryPersonChip person={m.target2} label="também alvo" />}
                      </div>
                    )}
                    <p className="story-scene-text">{m.text}</p>
                    {(m.actor?.quote || m.target?.quote) && (
                      <div className="story-quotes">
                        {m.actor?.quote && (
                          <p><strong style={{ color: m.actor.color }}>{m.actor.name}</strong>
                            {m.actor.personality ? <span className="story-quote-personality"> · {m.actor.personality}</span> : null}
                            : “{m.actor.quote}”</p>
                        )}
                        {m.target?.quote && (
                          <p><strong style={{ color: m.target.color }}>{m.target.name} reagiu</strong>
                            {m.target.personality ? <span className="story-quote-personality"> · {m.target.personality}</span> : null}
                            : “{m.target.quote}”</p>
                        )}
                      </div>
                    )}
                    {m.outcome && <p className="story-outcome"><strong>Resultado:</strong> {m.outcome}</p>}
                    {m.prompt && <p className="story-prompt">🎭 {m.prompt}</p>}
                    {mode === "player" && me?.silenced && (
                      <p className="story-silenced" role="status">🤐 Silêncio Forçado: você não reage nem fala nesta rodada. “Prefiro ficar em silêncio.”</p>
                    )}
                    {mode === "player" && !me?.silenced && (
                      <div className="story-actions">
                        <button type="button" onClick={() => interpret(m)}
                          aria-label={`Interpretar a cena ${m.sceneNo}: ${m.title}`}
                          className="story-action story-action-main">🎭 Interpretar esta cena</button>
                        <button type="button" onClick={() => interpret(m, starterFor("acusar", m))}
                          aria-label={`Acusar respondendo à cena ${m.sceneNo}`} className="story-action">☝️ Acusar</button>
                        <button type="button" onClick={() => interpret(m, starterFor("defender", m))}
                          aria-label={`Defender-se respondendo à cena ${m.sceneNo}`} className="story-action">🛡️ Defender-me</button>
                        <button type="button" onClick={() => interpret(m, starterFor("provocar", m))}
                          aria-label={`Provocar com a fala do seu personagem na cena ${m.sceneNo}`} className="story-action">🔥 Provocar</button>
                      </div>
                    )}
                  </article>
                );
              }
              const mp = st.players.find((x: S) => x.id === m.playerId);
              return (
                <div key={m.seq} className={`chat-fala rounded-xl px-3 py-2 ${m.narrator ? "border border-[var(--accent)] bg-[#241a08]" : "bg-[var(--surface2)]"}`}>
                  <p className="text-sm font-bold" style={{ color: m.color }}>
                    {m.narrator ? "🎩 Detetive (mestre da mesa)" : `${m.name}${m.personality ? ` · ${mp?.personalityInfo?.icon ? `${mp.personalityInfo.icon} ` : ""}${m.personality}` : ""}`}
                    <span className="ml-2 font-normal text-[var(--dim)]">rodada {m.round}</span>
                  </p>
                  {m.replyTitle && <p className="chat-reply-chip">↩️ respondendo à cena: {m.replyTitle}</p>}
                  <p className="text-[17px] leading-snug">{m.text}</p>
                </div>
              );
            })}
          </>
        ) : (
          <>
            {spectators.length === 0 && (
              <p className="italic text-[var(--dim)]">Ninguém assistindo conversou ainda. Quem abre o link da TV pode torcer e comentar aqui, sem entrar na partida.</p>
            )}
            {spectators.map((m: S) => (
              <div key={m.seq} className="rounded-xl bg-[var(--surface2)] px-3 py-2">
                <p className="text-sm font-bold text-[#7fc8a4]">
                  👀 {m.name}
                  <span className="ml-2 font-normal text-[var(--dim)]">assistindo · rodada {m.round}</span>
                </p>
                <p className="text-[17px] leading-snug">{m.text}</p>
              </div>
            ))}
          </>
        )}
        <div ref={endRef} />
      </div>
      {tab === "jogadores" && mode === "player" && me?.silenced && (
        <p className="story-silenced mt-3" role="status">🤐 Silêncio Forçado: sem falar na mesa nesta rodada. “Prefiro ficar em silêncio.”</p>
      )}
      {tab === "jogadores" && mode === "player" && !me?.silenced && (
        <div className="mt-3">
          {replyTo && (
            <div className="chat-replying" role="status">
              <span className="min-w-0 flex-1">🎭 Interpretando a cena {replyTo.sceneNo}: <strong>{replyTo.title}</strong></span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancelar resposta à cena"
                className="chat-replying-cancel">×</button>
            </div>
          )}
          <div className="flex gap-2">
            <input ref={inputRef} aria-label="Falar na mesa como seu personagem" value={playerText} {...FIELDS.act.text}
              onChange={(e) => setPlayerText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") sendPlayer(); }}
              placeholder={replyTo
                ? `Responda à cena como ${me?.personality ?? "seu personagem"}…`
                : `Fale como ${me?.personality ?? "seu personagem"}… acuse, blefe, interprete`}
              className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[17px]" />
            <button type="button" onClick={sendPlayer} disabled={busy || !playerText.trim()}
              className="rounded-xl bg-[var(--accent)] px-4 font-display font-bold text-[var(--on-accent)] disabled:opacity-40">Falar</button>
          </div>
        </div>
      )}
      {tab === "jogadores" && mode === "tv" && (
        <p className="mt-2 text-sm italic text-[var(--dim)]">
          História pública da mesa: cada carta jogada vira cena aqui. Quem assiste só lê nesta aba e conversa na arquibancada 👀.
        </p>
      )}
      {tab === "espectadores" && mode === "tv" && (
        <div className="mt-3 space-y-2">
          <div className="flex gap-2">
            <input aria-label="Seu nome de espectador" value={specName} {...FIELDS.spectatorChat.name}
              onChange={(e) => setSpecName(e.target.value)} placeholder="Seu nome"
              className="w-36 shrink-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[16px]" />
            <input aria-label="Conversar assistindo" value={specText} {...FIELDS.spectatorChat.text}
              onChange={(e) => setSpecText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void sendSpec(); }}
              placeholder="Torça, comente, acuse da arquibancada…"
              className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[16px]" />
            <button type="button" onClick={() => void sendSpec()} disabled={sending}
              className="rounded-xl bg-[var(--emerald)] px-4 font-display font-bold text-white disabled:opacity-40">
              {sending ? "Enviando…" : "Enviar"}
            </button>
          </div>
          {specError && <p role="alert" className="rounded-lg bg-[#3a1512] px-3 py-2 text-[#f0b8b0]">{specError}</p>}
        </div>
      )}
      {tab === "espectadores" && mode === "player" && (
        <p className="mt-2 text-sm italic text-[var(--dim)]">
          Arquibancada de quem assiste pela TV — responda para eles na história e mesa.
        </p>
      )}
    </div>
  );
}

// ================================================================
// Votação final na tela grande (Yuri): arte com todos os
// jogadores enfileirados no palco, o Detetive de costas olhando
// para eles, e a gente vota clicando no jogador. A justificativa
// é falada na mesa e escrita aqui; a mesa vota livre, mas o
// Detetive prende a menor credibilidade (empate, ele escolhe
// clicando num dos empatados). Na TV a mesma cena, sem votar,
// mostrando os votos e os porquês conforme chegam.
// ================================================================
export function VotingScene({ st, me, doAct, busy, tv, embedded, onClose }: S) {
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  const suspects: S[] = st.players.filter((p: S) => p.cred !== null);
  const detectiveP = st.players.find((p: S) => p.id === st.detectiveId);
  const lowest = suspects.length ? Math.min(...suspects.map((p: S) => p.cred)) : null;
  const tally: Record<string, number> = {};
  for (const v of Object.values(st.votes ?? {}) as S[]) tally[v.targetId] = (tally[v.targetId] ?? 0) + 1;
  const myVote = me ? st.votes?.[me.id] : null;
  const arrestTie: string[] = st.arrestTie ?? [];
  const canVote = !tv && me && st.phase === "votacao" && !myVote && !me.silenced && !arrestTie.length;
  const canArrest = !tv && me && st.phase === "votacao" && arrestTie.length > 0 && me.id === st.detectiveId;
  const pending = suspects.filter((p: S) => !p.silenced && !st.votes?.[p.id]);
  const selectedP = suspects.find((p: S) => p.id === selected);
  const clickSuspect = (p: S) => {
    if (canVote) setSelected(p.id);
    else if (canArrest && arrestTie.includes(p.id)) setSelected(p.id);
  };
  const status = st.phase === "votacaoEvento"
    ? !st.voteEvent
      ? `${detectiveP?.name ?? "O Detetive"}, de costas para nós, puxa e lê o Evento da votação.`
      : `${st.players.find((p: S) => p.id === st.voteEvent.deciderId)?.name ?? "Alguém"} decide se o Evento da votação vale.`
    : arrestTie.length
      ? `Empate na menor credibilidade (${lowest}): ${detectiveP?.name ?? "o Detetive"} escolhe quem prender, clicando num dos empatados.`
      : tv
        ? `A mesa vota clicando nos jogadores. ${detectiveP?.name ?? "O Detetive"} observa de costas — e prende quem tiver menos credibilidade.`
        : myVote
          ? `Seu voto foi em ${suspects.find((p: S) => p.id === myVote.targetId)?.name ?? "alguém"}. ${pending.length ? `Falta votar: ${pending.map((p: S) => p.name).join(", ")}.` : "Todos votaram."}`
          : me?.silenced
            ? "🤐 Silêncio Forçado: você não pode votar, porque não pode falar o porquê."
            : "Clique num jogador da fileira para votar nele — e fale o porquê.";
  return (
    <section
      className={`voting-scene ${embedded ? "voting-scene-embedded" : "fixed inset-0 z-30"}`}
      role="dialog" aria-label="Votação final: todos os jogadores enfileirados, o Detetive de costas olhando. Clique num jogador para votar.">
      <img src={votacaoFundo} alt="" aria-hidden className="voting-scene-bg" />
      <div className="voting-scene-shade" aria-hidden />
      <div className="voting-scene-inner">
        <header data-lb="votacao:titulo" className="voting-scene-head">
          <div className="min-w-0">
            <p className="voting-scene-kicker">🗳️ A MESA DECIDE</p>
            <h2 className="voting-scene-title font-display">
              <AnimatedTitle text="VOTAÇÃO FINAL" />
            </h2>
            <p className="voting-scene-sub">Quem é o Assassino? {detectiveP ? <>🕵️ <strong>{detectiveP.name}</strong>, o Detetive, olha de costas para a fileira.</> : null}</p>
          </div>
          {!tv && onClose && (
            <button type="button" onClick={onClose} aria-label="Ver a mesa e minhas cartas"
              className="voting-scene-close">🂡 Mesa/cartas</button>
          )}
        </header>

        <div data-lb="votacao:fileira" className="voting-lineup" role="group" aria-label="Jogadores enfileirados para votar">
          {suspects.map((p: S, i: number) => {
            const img = characterImg(p.personality);
            const isLowest = p.cred === lowest;
            const clickable = canVote || (canArrest && arrestTie.includes(p.id));
            const voted = !!st.votes?.[p.id];
            return (
              <button key={p.id} type="button" disabled={!clickable || busy}
                onClick={() => clickSuspect(p)}
                aria-pressed={selected === p.id}
                aria-label={canArrest
                  ? `Prender ${p.name}, ${p.personality ?? ""}, credibilidade ${p.cred}`
                  : `Votar em ${p.name}, ${p.personality ?? ""}, credibilidade ${p.cred}${isLowest ? ", menor credibilidade: o Detetive prende" : ""}`}
                className={`voting-suspect ${selected === p.id ? "voting-suspect-sel" : ""} ${isLowest ? "voting-suspect-lowest" : ""} ${clickable ? "voting-suspect-clickable" : ""}`}
                style={{ animationDelay: `${i * 0.12}s` }}>
                <span className="voting-suspect-frame" style={{ borderColor: p.color }}>
                  {img
                    ? <img src={img} alt={`${p.name} — ${p.personality ?? ""}`} className="voting-suspect-img" />
                    : <span className="voting-suspect-fallback" aria-hidden>🎭</span>}
                  {tally[p.id] ? <span className="voting-suspect-tally" aria-label={`${tally[p.id]} voto(s)`}>🗳️ {tally[p.id]}</span> : null}
                  {voted && <span className="voting-suspect-voted" aria-hidden>✓ votou</span>}
                  {isLowest && <span className="voting-suspect-risk">⚠️ menor ⭐</span>}
                </span>
                <span className="voting-suspect-plate">
                  <span className="voting-suspect-rank">{suspects.filter((x: S) => x.cred > p.cred).length + 1}º no ranking</span>
                  <strong style={{ color: p.color }}>{p.name}</strong>
                  <small>{p.personality ?? ""}{p.jailed ? ` · ⛓ ${adjS(p.name, p.personality, "preso", "presa")}` : ""}{p.silenced ? " · 🤐 silêncio" : ""}</small>
                  <span className="voting-suspect-cred">⭐ {p.cred}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div data-lb="votacao:painel" className="voting-scene-foot">
          <p className="voting-scene-status" role="status">{status}</p>
          {Object.keys(st.votes ?? {}).length > 0 && (
            <ul className="voting-votes" aria-label="Votos dados e os porquês">
              {(Object.entries(st.votes ?? {}) as [string, S][]).map(([voterId, v]) => {
                const voter = st.players.find((p: S) => p.id === voterId);
                const target = st.players.find((p: S) => p.id === v.targetId);
                return (
                  <li key={voterId}>
                    <strong>{voter?.name}</strong> → <strong>{target?.name}</strong>
                    {v.reason ? <span> — “{v.reason}”</span> : null}
                  </li>
                );
              })}
            </ul>
          )}
          {st.phase === "votacaoEvento" && !st.voteEvent && !tv && me?.id === st.detectiveId && (
            <button type="button" className="voting-scene-btn" disabled={busy}
              onClick={() => doAct("drawEvent")}>🎴 Puxar o Evento da votação</button>
          )}
          {st.phase === "votacaoEvento" && st.voteEvent?.step === "decisao" && !tv && me?.id === st.voteEvent.deciderId && (
            <div className="voting-scene-row">
              <button type="button" className="voting-scene-btn flex-1" disabled={busy}
                onClick={() => doAct("voteEventDecision", { apply: true })}>O Evento vale!</button>
              <button type="button" className="voting-scene-btn voting-scene-btn-ghost flex-1" disabled={busy}
                onClick={() => doAct("voteEventDecision", { apply: false })}>Não vale</button>
            </div>
          )}
          {canVote && (
            <div className="voting-scene-row voting-scene-vote">
              <input aria-label="Por que você vota nessa pessoa" value={reason}
                onChange={(e) => setReason(e.target.value)} {...FIELDS.act.reason}
                placeholder={selectedP ? `Fale o porquê e escreva: voto em ${selectedP.name} porque…` : "Clique num jogador, fale o porquê e escreva aqui…"}
                className="voting-scene-reason" />
              <button type="button" className="voting-scene-btn" disabled={busy || !selected || !reason.trim()}
                onClick={() => doAct("vote", { targetId: selected, reason: reason.trim() })}>
                🗳️ Votar{selectedP ? ` em ${selectedP.name}` : ""}
              </button>
            </div>
          )}
          {canArrest && (
            <button type="button" className="voting-scene-btn voting-scene-btn-arrest"
              disabled={busy || !selected || !arrestTie.includes(selected)}
              onClick={() => doAct("arrest", { targetId: selected })}>
              ⛓ Prender{selectedP && arrestTie.includes(selected) ? ` ${selectedP.name}` : " — clique num empatado"}
            </button>
          )}
          <p className="voting-scene-rule">
            A mesa vota livre, mas o Detetive é obrigado a prender quem tiver <strong>menos credibilidade</strong>
            {lowest !== null ? <> — agora é {suspects.filter((p: S) => p.cred === lowest).map((p: S) => p.name).join(" e ")} (⭐ {lowest})</> : null}.
          </p>
        </div>
      </div>
    </section>
  );
}
