# Revisão de UI/UX — diagnóstico e plano de execução

_2026-11-29 · base `main` @ 216d7f0 · escopo: frontend (Angular). Documento de trabalho, não versionado até
o dono decidir._

Avaliação feita sobre o app real: 30 capturas via Playwright com a API mockada (celular 390×844 claro e
escuro, desktop 1366×800), mais leitura dos templates e estilos. As decisões de design já estão tomadas
aqui — quem executa não precisa escolher cor, texto ou layout, só implementar e verificar.

## 1. Diagnóstico

**O que já está bom (não mexer):** base de tokens em `styles.scss`, tema escuro sem flash, skeletons e
estados vazio/erro padronizados, diálogo de confirmação com foco preso, rascunho local do palpite, hero do
Início com contagem regressiva, link público (é a melhor tela do produto), landing limpa.

**Os problemas, em ordem de impacto no usuário:**

1. **A tarefa principal (palpitar no celular) é a tela mais frágil.** Os nomes dos times viram "Man…",
   "Wes…", "Arse…"; Manchester United e Manchester City ficam idênticos ("Man…" + selo "MAN"), West Ham e
   West Brom também. O botão de salvar fica no fim de ~1.800 px de rolagem (só é fixo a partir de 768 px).
   O botão diz "Salvo ✓" mesmo com "Faltam 4 jogo(s)" ao lado. Os campos de placar não têm rótulo
   acessível nem avançam sozinhos.
2. **No celular não dá para trocar de grupo nem ver em qual grupo se está.** O botão é
   `d-none d-sm-inline-flex`. A barra superior gasta o espaço com tema, idioma e sair (um toque, sem
   confirmação).
3. **O participante logado tem uma classificação pior que o visitante anônimo.** O link público tem
   busca, linha expansível por rodada e "Como se pontua"; a tela interna repete o pódio na lista e mostra
   "Rodadas: 13 · Ausências: 0 · Punições: 0" em toda linha.
4. **Vocabulário de admin vazando para o participante.** A lista de rodadas diz "Publicada / Bloqueada /
   Pontuada"; o Início diz "Rodada aberta". "Ver palpites" (dos outros) aparece colado em "Continuar
   palpites" (os meus).
5. **Cor sem semântica.** Vermelho significa FA Cup, multiplicador ×3, jogo ao vivo, eliminado, prazo
   urgente e erro. Há dois azuis (`#2563eb` nos botões, `#0d6efd` do Bootstrap em links, selos, barras de
   progresso e abas). Bordas coloridas de card significam "clássico", "League One", "você" e "eliminado".
6. **Contraste abaixo de AA no tema claro.** `--muted` `#8a94a6` dá 3,06:1 no branco e 2,80:1 no fundo
   (mínimo 4,5:1) e é a cor de todo texto secundário. Pílula "Bloqueada" 1,96:1, "Publicada" 2,89:1,
   texto verde `#16a34a` 3,30:1, branco no início do gradiente do hero 2,84:1. Há textos de 8–10 px.
7. **Bugs visuais concretos:** título do hero escuro sobre verde no tema claro; placar quebra em duas
   linhas no espelho ("2 -" / "2"); pílulas `text-bg-light` brancas no tema escuro; acerto de zero pontos
   aparece como "+0" verde; barra de carregamento global empurra a página 3 px; `theme-color` azul
   Bootstrap com navbar azul-marinho; selo "Copa do Mundo FIFA 2026" na landing (a Copa acabou em julho).
8. **Admin no celular é hub-and-spoke.** O sub-menu só existe no desktop; o painel abre com seis contadores
   não clicáveis e um CTA gigante "Criar temporada" (ação anual), enquanto o que precisa de ação (rodada
   aguardando resultado, 2 solicitações pendentes) fica abaixo. O detalhe da rodada tem ~5.250 px de altura
   e lista os jogos duas vezes.
9. **Estados pós-prazo do Início são um card com uma frase.** Justamente quando os jogos estão rolando.

## 2. Regras para quem executa

- Ler `CLAUDE.md` antes. Ícones só via `<app-icon>` (registrar em `provideLucideIcons` no `app.config.ts`);
  CSS compartilhado em `src/styles.scss` (orçamento de estilo por componente: 4 kB); `core` não importa
  `shared`, features não importam umas às outras.
- **Um bloco = um branch a partir de `main` = um PR.** Os blocos são independentes, exceto que C–I usam as
  classes criadas no bloco B (fazer A e B primeiro). Não commitar nem dar push sem o dono pedir: merge em
  `main` pode publicar em produção.
- Toda string nova entra em `public/i18n/pt-BR.json` **e** `en-US.json` (rodar o comando de paridade do
  `CLAUDE.md`). Ao mudar um texto existente, procurar o texto antigo em `frontend/e2e/` e em `*.spec.ts` e
  atualizar os testes.
- Não tocar em `shared/utils/*-message.util.ts` (texto enviado por WhatsApp; o OCR depende do formato).
- Verificação por bloco, a partir de `frontend/`: `npm run format`, `npm run lint`,
  `npm test -- --watch=false`, `npm run build`, `npm run e2e` (se falhar na primeira rodada fria, rodar de
  novo antes de culpar o diff).
- **Verificação visual obrigatória** (antes/depois, claro e escuro, 390 px e 1366 px). Existe um spec
  temporário, não versionado, `frontend/e2e/zz-ux-capture.e2e.ts`. **Nunca commitar; apagar ao terminar o
  último bloco.** Uso (bash, em `frontend/`):
  `UX_OUT=<pasta fora do repo> npx playwright test e2e/zz-ux-capture.e2e.ts --project=chromium --reporter=line`
  (`-g "predictions"` filtra por tela). Abrir os PNG e conferir cada critério de pronto.

## 3. Blocos

### Bloco A — Correções visíveis (`fix(ui): …`)

| # | Problema | Mudança | Arquivo |
|---|----------|---------|---------|
| A1 | Título "Rodada N" escuro sobre o hero verde (herda `h2 { color: var(--ink) }`) | `.hero-title { color: #fff; }` | `features/dashboard/dashboard.scss` |
| A2 | Placar quebra em duas linhas no espelho | No `<span class="fw-semibold">` do placar: adicionar `text-nowrap flex-shrink-0` | `features/rounds/mirror.html` (~l.84) |
| A3 | Acerto de 0 ponto mostra "+0" em selo verde | Se `s.finalPoints === 0`, usar o mesmo selo neutro do `@else` e não mostrar a conta `base × mult =` | `features/rounds/results.html` (~l.65–75) |
| A4 | Barra de carregamento global desloca o layout 3 px | Tornar a `.progress` `position: fixed; top: 0; left: 0; right: 0; z-index: 1040` (classe `.app-loadbar` em `styles.scss`, tirar o `style` inline) | `layout/shell.html` (l.101–108) |
| A5 | `theme-color` `#0d6efd` não bate com a navbar | `#161d2c` no `<meta name="theme-color">` e em `theme_color`; `background_color` → `#f3f5f9` | `src/index.html`, `public/manifest.webmanifest` |
| A6 | Plural preguiçoso "jogo(s)" nas telas do participante | `rounds.games` → "jogos"/"games". `predictions.remaining` vira duas chaves: `remainingOne` ("Falta 1 jogo" / "1 match left") e `remainingMany` ("Faltam {{count}} jogos" / "{{count}} matches left"), escolhidas no template por `remaining() === 1`. Mesmo tratamento em `adminRounds.games` | i18n, `rounds.html`, `predictions.html`, `admin-rounds.ts` |
| A7 | Selo da landing datado | `landing.heroBadge` → "Bolão entre amigos" / "Predictions with friends" | i18n |
| A8 | "League One" aparece duas vezes no mesmo card (selo da competição + selo especial) | Remover o selo `predictions.leagueOne` (o ×2 já comunica). Se a chave ficar sem uso, apagá-la dos dois JSON | `predictions.html` (l.84–86), `shared/components/match-list/match-list.ts` (l.40–42) |
| A9 | Letra "x" como separador de times | Trocar por "×" | `results.html` (l.54), `mirror.html` (l.40), `mirror.ts` (l.46) |
| A10 | Ícone de relógio ao lado da contagem de jogos | Remover o `<app-icon name="clock">` dessas duas linhas | `rounds.html` (l.29), `admin-rounds.ts` |
| A11 | "Finalizado" (editor de resultados) e "Encerrado" (lista de jogos) para o mesmo estado, na mesma tela | `adminResults.finished` → "Encerrado" (igual a `matchStatus.Finished`) | i18n pt-BR |

**Pronto quando:** as capturas `dashboard`, `mirror`, `results`, `predictions`, `landing` mostram cada item
corrigido nos dois temas; suíte verde.

### Bloco B — Fundação visual (`feat(ui): design tokens …`)

Tudo em `src/styles.scss`, salvo indicação.

**B1. Um azul só.** Em `:root`: `--bs-primary: #2563eb; --bs-primary-rgb: 37, 99, 235;
--bs-link-color: #2563eb; --bs-link-color-rgb: 37, 99, 235; --bs-link-hover-color: #1d4fd0;
--bs-link-hover-color-rgb: 29, 79, 208;`. Em `:root[data-bs-theme='dark']`: `--bs-link-color: #7aa7ff;
--bs-link-color-rgb: 122, 167, 255; --bs-link-hover-color: #a5c3ff; --bs-link-hover-color-rgb: 165, 195, 255;`.
O Bootstrap compilado fixa `#0d6efd` em alguns componentes: acrescentar
`.progress { --bs-progress-bar-bg: var(--bs-primary); }`,
`.nav-pills { --bs-nav-pills-link-active-bg: var(--bs-primary); }` e
`.form-check-input:checked { background-color: var(--bs-primary); border-color: var(--bs-primary); }`.
Trocar os `#2563eb` literais de `styles.scss` por `var(--bs-primary)` onde for cor sólida.
Papéis: **azul = ação/link/foco/"você"; verde = marca e resultado positivo; âmbar = multiplicador e
atenção; vermelho = só ao vivo, eliminado, destrutivo e erro.**

**B2. Contraste AA.**
- `--muted` (tema claro) `#8a94a6` → `#667085` (4,97:1 no branco; 4,56:1 no fundo). Tema escuro fica.
- Verde como texto: `--bs-success-rgb: 21, 128, 61` (`#15803d`, 5,02:1 com branco). `.btn-success`:
  fundo/borda `#15803d`, hover `#166534`. No tema escuro: `.text-success { color: #4ade80 !important; }`.
- Navegação inferior ativa (`layout/shell.scss`): cor `var(--brand-700)`; no escuro `#4ade80`.
- Hero do Início (`dashboard.scss`): gradiente `#15803d → #0b5f2c` (branco passa a 5,0:1 no ponto mais claro).
- Pílulas de status: em cada `.r--*` acrescentar `--c-ink` (draft `#475569`, published `#0f7a39`, locked
  `#b45309`, scored `#1d4fd0`, cancelled `#b91c1c`) e usar `color: var(--c-ink, var(--c))` em `.round-pill`
  e `.round-tile`. No tema escuro: `--c-ink: var(--c)`.

**B3. Selos com semântica.**
- Novas classes: `.badge-soft` (fundo `var(--surface-2)`, texto `var(--ink-soft)`, borda
  `1px solid var(--border-strong)`); `.badge-accent` (fundo `rgba(37,99,235,.1)`, texto `#1d4fd0`; escuro
  `#93b4ff`); `.badge-mult` (fundo `rgba(245,158,11,.16)`, texto `#b45309`; escuro `#fbbf24`);
  `.badge-mult--high` (fundo `#b45309`, texto `#fff`); `.score-chip` (fundo `var(--ink)`, texto
  `var(--surface)`, mesmo raio/peso de `.badge`); `.surface-note` (fundo `var(--surface-2)`, borda
  `var(--border)`, texto `var(--ink)`).
- `competition-badge.ts`: todas as competições → `badge badge-soft` (apagar o mapa de cores).
- `multiplier-badge.ts`: ×2 → `badge badge-mult`; ×3 ou mais → `badge badge-mult badge-mult--high`.
- "Clássico" (`predictions.html`, `results.html`, `match-list.ts`): `badge badge-accent`.
- Tirar as bordas coloridas de card `[class.border-primary]="classic(m)"` e
  `[class.border-warning]="leagueOne(m)"` (`predictions.html` l.71, `match-list.ts` l.31).
- Substituir todo `text-bg-light border` por `badge-soft`, `alert-light border` por `surface-note` e
  `badge text-bg-dark` por `badge score-chip`. Ocorrências: `features/rounds/predictions.html` (2),
  `features/rounds/results.html` (2), `features/admin/rounds/admin-round-detail.html` (3),
  `admin-matches.html` (1), `admin/ocr/admin-ocr-batches.html` (1), `admin/audit/admin-audit.ts` (1),
  `shared/components/fixture-selection/fixture-selection.html` (2), `match-list.ts` (1).
- Pílula de prazo do palpite (`predictions.html` l.14–19): um único `badge badge-soft` com o texto
  "Fecha em" + o tempo (hoje é um selo dentro de outro); vira `text-bg-danger` na última hora.

**B4. Piso tipográfico de 11 px.** `.round-tile__label` 0.5 → 0.6875rem; `.cd-label` 0.6 → 0.6875rem;
`.season-pill__label` 0.62 → 0.6875rem; `.section-label` 0.7 → 0.75rem; `.app-bottomnav__link` 0.7 →
0.75rem. Iniciais dentro de avatar ficam como estão.

**B5. Um padrão de carregamento.** `predictions.html`, `results.html`, `mirror.html`: trocar
`<app-loading />` por `<app-skeleton-list />` (e ajustar imports).

**Pronto quando:** nenhuma das capturas tem selo branco no tema escuro; nenhuma tem azul `#0d6efd`
(conferir "Geral/Rodada" do link público, links do login, barra de progresso do palpite); vermelho só
aparece em "Eliminado"; `node` com a fórmula WCAG confirma ≥ 4,5:1 para os pares listados em B2.

### Bloco C — Tela de palpite (`feat(predictions): …`)

Arquivos: `features/rounds/predictions.{html,scss,ts}`; depois replicar a linha de placar em
`shared/components/round-results-editor/round-results-editor.ts` e
`features/admin/predictions/admin-manual-predictions.html` (usam as mesmas classes).

- **C1. Linha de placar em "placar de TV".** Grade `1fr auto auto auto 1fr`: nome do mandante alinhado à
  direita, campo, "×", campo, nome do visitante alinhado à esquerda — os nomes encostam nos campos.
  Remover os selos `.team-badge` (sigla de 3 letras com cor derivada do nome: colidem e não são escudos).
  Nomes com `white-space: normal; line-height: 1.2` (quebram em até 2 linhas, **sem reticências**). Abaixo
  de 576 px mostrar `shortTeamName(nome)` de `@shared/utils/team-name.util` ("Man Utd", "Man City",
  "West Brom", "Wolves"); a partir de 576 px, o nome completo.
- **C2. Largura de leitura no desktop.** `:host { display: block; max-width: 720px; margin-inline: auto; }`
  em `predictions`, `results` e `mirror` (hoje o card tem 1.115 px e cada nome fica a ~300 px do seu campo).
- **C3. Barra de salvar fixa no celular.** Criar `--bottomnav-h: 3.75rem` em `:root`. `.predictions-bar`:
  `position: sticky; z-index: 5; bottom: calc(var(--bottomnav-h) + env(safe-area-inset-bottom, 0px) + 0.5rem)`
  abaixo de 768 px e `bottom: 1rem` acima.
- **C4. Estado e botão sem contradição.** Texto à esquerda, um só por vez: faltando jogos → "Faltam N
  jogos" (muted); tudo preenchido e não salvo → "Alterações não salvas" (`text-warning-emphasis`); salvo →
  ícone check + "Palpites salvos" (`text-success`). Botão sempre "Salvar palpites" (`predictions.save`),
  `[disabled]="saving() || saved()"`. Remover o selo `predictions.unsaved` separado e a chave
  `predictions.saved` como rótulo de botão (apagar chaves que ficarem sem uso).
- **C5. Digitação.** Campos `type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2"
  autocomplete="off" enterkeyhint="next"`; no handler, remover não-dígitos do valor. Avanço automático: se
  após a digitação o campo tem exatamente 1 caractere, focar o próximo `.score-box` (mandante → visitante →
  próximo jogo); com 2 caracteres não avança (permite "10"). `Number(...)` no `save()` já existe; conferir
  que rascunho (`persistDraft`/`applyDraft`) e testes seguem verdes com valores string.
- **C6. Acessibilidade.** `[attr.aria-label]` em cada campo com a chave nova `predictions.scoreFor`:
  "Gols de {{team}}" / "{{team}} goals" (nome completo do time).

**Pronto quando:** em 390 px nenhum nome tem reticências e United/City são distinguíveis; a barra de
salvar está visível sem rolar; digitar `1 0 2 1` preenche dois jogos sem tocar na tela; em 1366 px a lista
tem ≤ 720 px; leitor de tela anuncia "Gols de Arsenal".

### Bloco D — Shell e navegação (`feat(shell): …`)

- **D1. Menu de conta.** Em `layout/shell.html`, substituir os controles da direita (tema, PT/EN, selo
  super admin, botão de grupo, chip do usuário, sair) por: botão de grupo (≥ 576 px, estilo fantasma igual
  ao `.app-logout`, não branco) + **botão-avatar 40×40** com as iniciais que abre um dropdown do Bootstrap
  (o bundle JS já é carregado em `angular.json`; usar `data-bs-toggle="dropdown"` e
  `data-bs-auto-close="outside"`, menu `dropdown-menu-end`). Itens, nesta ordem: cabeçalho com nome e
  e-mail; selo super admin (se `auth.isAdmin()`); "Grupo: <nome>" + ação "Trocar de grupo"
  (`switchGroup()`); divisor; idioma (os dois botões PT/EN atuais); tema (ícone + "Tema escuro"/"Tema
  claro"); divisor; "Sair" em `text-danger`. Vale para celular e desktop. Atualizar
  `e2e/language-switch.e2e.ts` (abrir o menu antes de clicar no idioma).
- **D2. Trilha × Voltar.** `@media (max-width: 767.98px) { .page-trail { display: none; } }` em
  `styles.scss` (no celular fica só o "Voltar"). A saudação do Início deixa de usar `.page-trail`: criar
  `.greeting` com o mesmo estilo em `dashboard.scss`.
- **D3. Sub-menu do admin no celular.** Em `features/admin/shell/admin-layout.ts`, tirar `d-none d-md-flex`
  e, abaixo de 768 px, usar `flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none;` com
  `white-space: nowrap; flex: none` nos links (faixa de chips rolável).
- **D4. Mostrar senha.** Botão olho dentro do campo de senha em `features/auth/login.html` e
  `register.html` (alternar `type`), com `aria-label` traduzido; registrar `eye-off` no `app.config.ts`.

**Pronto quando:** em 390 px dá para trocar de grupo, idioma e tema e sair pelo menu; a barra superior
tem marca + avatar; o admin troca de área sem voltar ao painel.

### Bloco E — Lista de rodadas (`feat(rounds): …`)

Arquivos: `features/rounds/rounds.{html,ts}`, i18n.

- **E1. Status na língua do participante.** Novas chaves `participantStatus.open|live|final` = "Aberta" /
  "Em andamento" / "Finalizada" (en: "Open" / "In progress" / "Final"). Regra: `Published` com prazo
  aberto → open; `Published` com prazo vencido ou `Locked` → live; `Scored` → final. `status.*` continua
  só no admin.
- **E2. Um botão primário na tela.** Só a rodada aberta tem botão cheio. Rótulo conforme o progresso
  (buscar `predictionsApi.getMine(id)` para cada rodada aberta): 0 → "Palpitar"; parcial → "Continuar
  palpites (6/10)"; completo → "Editar palpites" (reusar `dashboard.continue` / `dashboard.editPredictions`).
- **E3. Rodadas em andamento e finalizadas viram linha tocável.** O card inteiro é link (finalizada →
  `results`; em andamento → `temporary-standings`), com chevron à direita e sem botões empilhados; "Palpites
  do grupo" vira link de texto secundário dentro do card quando `canViewOthers`.
- **E4. Renomear o espelho.** `predictionsMirror.view`: "Palpites do grupo" / "Group predictions"
  (atualizar `e2e/participants-view-predictions.e2e.ts`, que procura "View predictions").

**Pronto quando:** a captura `rounds` tem exatamente um botão cheio e nenhuma palavra "Publicada",
"Bloqueada" ou "Pontuada".

### Bloco F — Resultado da rodada (`feat(results): …`)

Arquivos: `features/rounds/results.{html,ts}`.

- **F1. Resumo no topo** (dados já presentes em `results.participants`): total da rodada, posição na
  rodada ("3º de 12"), "N acertos em M jogos" (finalPoints > 0) e "K placares exatos" (`isExactScore`).
- **F2. Resultado legível de relance.** Por jogo: faixa lateral de 4 px + ícone — verde/`check` para
  placar exato, âmbar/`check` para só a coluna (`isCorrectColumn && !isExactScore`), neutro/`x` para erro.
  Linha "Placar **0 × 1** · Seu palpite **0 × 1**" lado a lado (hoje o placar real está num selo no canto
  oposto ao palpite).
- **F3. "Como se pontua".** `<details>` no fim da página com os pontos-base das cinco categorias, lidos de
  `ScoringConfigService.get(seasonId)` (`basePoints`; se vier 204/erro, esconder o bloco). O `seasonId` vem
  de `roundsApi.getById(roundId)` — `RoundResults` não o traz. Mesmo conteúdo
  do bloco equivalente em `features/public/public-standings.html` (~l.185–200) — copiar o markup, não
  importar entre features.

**Pronto quando:** dá para dizer quantos jogos acertei sem ler nenhum número de cálculo.

### Bloco G — Classificação (`feat(standings): …`)

Arquivo: `features/standings/standings.{html,ts}`.

- **G1.** Quando o pódio aparece (3+ participantes), a lista começa no 4º.
- **G2.** Tirar a linha "Rodadas · Ausências · Punições" de toda linha; mostrar só exceções, como chips
  `badge-soft`: "N ausências" se > 0, "−N pts" se punição > 0. No desktop, remover a coluna "Status" (o
  selo "Eliminado" fica ao lado do nome) e manter as demais.
- **G3.** Sob o total de cada linha (menos o líder), a distância para o líder em texto pequeno: "−51".
- **G4.** Campo "Buscar participante" quando houver mais de 10 linhas (filtro local por nome).

**Pronto quando:** a captura `standings` em 390 px mostra 8+ participantes sem rolar (hoje: 6).

### Bloco H — Início em todos os estados (`feat(dashboard): …`)

Arquivo: `features/dashboard/dashboard.{html,ts,scss}`.

- **H1. Rodada em andamento.** Card próprio (não mais uma frase): "Rodada N em andamento", "X de Y jogos
  encerrados", meus pontos parciais e posição na rodada (de `roundsApi.getTemporaryStandings(id)`), botões
  "Classificação parcial" e "Palpites do grupo".
- **H2. Aberta e em andamento ao mesmo tempo.** Hoje o `@else if` esconde a rodada bloqueada quando há uma
  aberta. Mostrar o hero da aberta e, abaixo, o card compacto de H1.
- **H3. Última rodada finalizada.** Card pequeno "Rodada N: 38 pts" com link para o resultado.
- **H4. Sem rodada aberta.** Usar `app-empty-state` com ícone e o texto atual.
- **H5.** No card "Posição geral", texto pequeno com a distância para o líder.

### Bloco I — Admin (`feat(admin): …`)

- **I1. Painel orientado a pendências** (`features/admin/dashboard/admin.{html,ts}`). Nova seção no topo,
  "Precisa de você", com um `action-card` por pendência, nesta prioridade: solicitações de cadastro
  pendentes; cada rodada `Locked` ("Rodada N aguardando resultados" → detalhe); cada rodada `Published`;
  sem temporada ativa → "Criar temporada". Sem pendências: uma linha "Tudo em dia". Os contadores descem
  para depois dessa seção; "Criar temporada" deixa de ser `cta-hero` e vira card comum na lista de atalhos.
- **I2. Detalhe da rodada** (`features/admin/rounds/admin-round-detail.html`): (a) com a rodada `Locked` ou
  `Scored`, a lista "Jogos (N)" do fim da página vai para um `<details>` fechado (o editor de resultados já
  lista os mesmos jogos); (b) em `admin-flavio-overrides.html`, quando a regra não se aplica e não há
  participantes, renderizar só a frase, sem título de seção nem tabela vazia; (c) "Cancelar rodada" e
  "Excluir rodada" saem do meio do fluxo e vão para um grupo "Zona de risco" (`section-label`) no fim da
  página, depois das mensagens.

## 4. Fora deste plano (precisa de backend ou decisão de produto)

- **Recuperar/trocar senha:** não existe endpoint nem tela. É a lacuna mais séria para usuários reais.
- **Histórico por rodada e setas de subida/descida na classificação interna:** `/seasons/:id/standings`
  não devolve as rodadas; o endpoint público devolve. Com esse dado, a tela interna pode reusar a linha
  expansível do link público.
- **"Seus pontos" em cada rodada finalizada da lista:** `RoundSummary` não tem o campo.
- **Espelho em matriz (participantes × jogos)** e visão "por jogo" com a distribuição dos palpites.
- **Rascunho no servidor** (já está no roadmap) e **ícones PNG 192/512 no manifesto** (hoje só SVG e ICO).
