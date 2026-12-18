# MIST // Toolkit (Electron + Android)

Aplicação que empacota as 5 ferramentas do `MIST // Toolkit` original (File Scanner, List Converter, Renamer, Weight Editor, Image Finder) e acrescenta **gestão completa de categorias**: criar, editar, eliminar e reordenar, com categorias de **HTML local** ou de **link externo**.

Corre em **Windows (Electron)** e em **Android (APK)** — as ferramentas e as categorias são exactamente as mesmas; só a plataforma muda.

O visual, as fontes (Orbitron / Share Tech Mono), as cores e o isolamento de cada ferramenta num `<iframe>` próprio foram mantidos exatamente como no HTML original. O `SHIM` de clipboard continua a ser injetado em cada iframe.

## Descarregar

Instalador oficial (compilado no GitHub Actions, runner `windows-latest`):

**https://github.com/MIST145/mist-toolkit/releases/latest**

→ `MIST-Toolkit-Setup-<versão>.exe` (≈78 MB, Windows x64)
→ `MIST-Toolkit-<versão>.apk` (≈120 KB, Android 7.0+)

Repositório: https://github.com/MIST145/mist-toolkit

---

## Versão Android (APK)

A mesma app, portada para telemóvel sem duplicar as ferramentas: o `src/renderer/` (shell) e o `resources/seed/html/` (ferramentas) são **os mesmos ficheiros** que o desktop usa — o Gradle copia-os para os assets do APK no build.

**Instalar**: descarrega o `MIST-Toolkit-<versão>.apk` da release, abre-o no telemóvel e autoriza *instalar de fontes desconhecidas*. Instala por cima da versão anterior (a assinatura é estável).

### Como funciona

| Desktop (Electron) | Android (WebView) |
|---|---|
| `mist-app://category/<id>/` | `https://appassets.androidplatform.net/assets/tools/<ficheiro>` (asset do APK) e `/user/<ficheiro>` (HTML importado) |
| `preload.js` → `window.mist` (IPC) | `src/renderer/mobile.js` → `window.mist` (store em JS + `MistNative`) |
| `categories-store.js` (fs + JSON) | mesmo modelo de dados, gravado via bridge em `files/categories.json` |
| `dialog.showOpenDialog` | Storage Access Framework (seletor de ficheiros/pastas do Android) |
| `will-download` + Guardar como | `MediaStore` → `Downloads/MIST Toolkit/` |
| `<webview>` para categorias Link | WebView nativa por cima da área da ferramenta (a página abre dentro da app) |
| `src/main/shim.js` (clipboard) | `android/app/src/main/assets/shim/mobile-shim.js` (clipboard, `<input type=file>`, `<a download>` e `showDirectoryPicker`) |

O shim móvel é injetado nas ferramentas pelo `AssetRouter`, por isso os HTML das ferramentas continuam sem uma linha alterada:

- **`<input type=file>` e `webkitdirectory`** → seletor do Android; os ficheiros chegam à ferramenta como `File` com `webkitRelativePath`, tal como no browser.
- **`showDirectoryPicker`** (Renamer, Image Finder) → handle emulado por cima do SAF: listar, ler, escrever e apagar ficheiros na pasta escolhida.
- **`<a download>` com `blob:`** → o ficheiro vai para `Downloads/MIST Toolkit/`.
- **`navigator.clipboard`** → fallback `execCommand` quando o WebView não expõe a API.

### Categorias Link no telemóvel

As categorias de link abrem **dentro da app**, na própria área da categoria, como as de HTML:

- Ao escolher a categoria, a página carrega numa WebView nativa que cobre a área da ferramenta; a barra superior continua acessível (gaveta e pesquisa).
- A altura da barra é medida no shell e enviada ao nativo (`openLink(url, título, topoCss)`), porque ela inclui `env(safe-area-inset-top)`: o recorte do ecrã deixa de tapar a barra.
- Os modais (nova categoria, gestão, paleta) começam abaixo da barra, por isso o menu continua sempre alcançável.
- A gaveta, o formulário e a paleta passam por cima: a WebView esconde-se e volta a aparecer quando fechas.
- O botão **voltar** navega para trás na página; no início do histórico fecha-a e voltas ao cartão da categoria.
- O cartão por baixo guarda sempre as saídas: **Abrir dentro da app**, **Abrir no navegador** (para sites que exigem o Chrome) e **Editar categoria**.
- Links `mailto:`, `tel:` e `intent://` continuam a ir para as apps do sistema; `target="_blank"` abre na mesma WebView.
- `<input type=file>` das páginas Link abre o seletor do Android; downloads `http(s)` vão para `Downloads/MIST Toolkit/` (blobs não são suportados).

### Limites conhecidos

- Ficheiros com mais de 2 MB não são carregados para dentro da ferramenta (imagens de packs normais ficam muito abaixo disso); o limite global por pasta é 96 MB.
- Um HTML importado é servido sozinho em `/user/<ficheiro>` — caminhos relativos para ficheiros ao lado dele não existem no telemóvel (no desktop funcionam).
- Não há atalhos de teclado: a sidebar é uma gaveta e cada item tem setas para subir/descer na ordem.

### Compilar o APK

```bash
npm run build:android
# → android/app/build/outputs/apk/release/app-release.apk
```

Requer JDK 17 + Android SDK 34 (`ANDROID_HOME`). O workflow compila também no GitHub Actions (job `android`, runner `ubuntu-latest`). A assinatura usa `android/keystore/mist-toolkit.jks` + `android/keystore.properties` (projeto pessoal: manter o mesmo keystore para as actualizações instalarem por cima).

---

## Temas

A aparência do shell vem de `src/renderer/themes.css` (carregada depois de `style.css`). Cada tema é um bloco de variáveis aplicado em `<html data-theme="…">`:

| Tema | Ideia | Cores |
|---|---|---|
| `mist` | original | azul aço, cantos vivos, mono |
| `holograma` | ciber violeta | fundo `#0a0a16 → #1a1a2e`, grelha de 40px, ciano `#00f7ff`, brilhos, raios 6px |
| `crt` | terminal antigo | fósforo âmbar `#ffb000`, scanlines, cantos vivos |
| `claro` | papel | fundo `#f3f0e8`, tinta `#1d2433`, serifa nos títulos, sombras suaves |
| `synthwave` | neon | magenta `#ff2d95` e violeta, cantos 14px, brilhos rosas |

Muda-se em **Gestão → Tema**; a escolha fica em `settings.theme` no `categories.json` e é aplicada no arranque. Os temas vestem o shell (barra, sidebar, modais, cartões, Gestão); o conteúdo das ferramentas HTML mantém o CSS próprio. As animações desligam-se com `prefers-reduced-motion`.

## Requisitos

- **Windows 10/11 (x64)** para correr o instalador.
- **Node.js 20+** para desenvolvimento e build.

## Correr em desenvolvimento

```bash
npm install
npm start
```

## Gerar o instalador Windows

```bash
npm run build:win
# → dist/MIST-Toolkit-Setup-1.0.0.exe
```

- Em **Windows** funciona tal e qual.
- Em **Linux** o `electron-builder` precisa de **wine32** (`dpkg --add-architecture i386 && apt-get install wine32`) para gerar o NSIS.
- Alternativa sem máquina Windows: o workflow `.github/workflows/build-release.yml` compila num runner `windows-latest` e publica o `.exe` nos Releases (ver abaixo).

---

## Onde ficam os dados

Tudo em `app.getPath('userData')`, que no Windows é `%APPDATA%\MIST Toolkit\`:

```
%APPDATA%\MIST Toolkit\
├── categories.json          # a lista de categorias e a ordem
└── html\
    ├── scanner.html         # extraído do HTML original no 1.º arranque
    ├── converter.html
    ├── renamer.html
    ├── weight-editor.html
    ├── image-finder.html
    └── <os teus ficheiros .html e os colados pelo formulário>
```

No primeiro arranque, se `categories.json` não existir, as 5 categorias originais são semeadas a partir de `resources/seed/` (não são código fixo: passam a ser dados que podes editar e apagar).

Para abrir a pasta sem procurar: **Ficheiro → Abrir pasta de dados**.

---

## Gerir categorias

Três caminhos, todos para o **mesmo** formulário:

| Onde | Ação |
|---|---|
| Sidebar | botão `+` (Nova categoria) |
| Sidebar | ícones de lápis / caixote que aparecem ao passar o rato sobre um item |
| Menu nativo | **Categorias → Nova / Editar selecionada / Eliminar selecionada / Ir para…** (`Ctrl+N`, `Ctrl+E`, `Ctrl+K`) |
| Teclado | `Ctrl+K` abre a paleta para saltar para qualquer categoria (`↑` `↓` + `Enter`) |

- **Reordenar**: arrasta um item na sidebar. A nova ordem é gravada imediatamente em `categories.json`.
- **Atalhos**: `Alt+1` … `Alt+9` seguem a ordem das categorias (as que abrem vista) e funcionam mesmo com o foco dentro da ferramenta ou do webview.
- As 5 categorias originais são editáveis e elimináveis como qualquer outra.

### Gestão: favoritos, abas e página inicial

O botão **Gestão** (roda dentada, no fundo da sidebar) abre um ecrã com duas partes:

- **Página inicial** — escolhe onde a app arranca: *Nenhuma* (primeira da lista), uma **categoria** existente, um **link** (`https://…`) ou um **ficheiro HTML**. Nos dois últimos casos é criada/atualizada uma categoria chamada **Início**, que podes editar como qualquer outra. A escolha fica gravada em `categories.json` (`settings.home`) e é respeitada em todos os arranques; se a categoria for eliminada, a preferência limpa-se sozinha.
- **Tudo criado** — lista completa, incluindo abas desativadas e categorias dentro de grupos, com:
  - **★ favorito**: a categoria sobe para o topo da sidebar, na secção *Favoritos*;
  - **interruptor**: desativa a aba (fica escondida da sidebar, sem apagar nada nem perder o HTML);
  - **lápis / caixote**: editar e eliminar.

Uma aba desativada também desaparece da paleta (`Ctrl+K`) e da numeração `Alt+N`; para voltar basta ligar o interruptor outra vez.

### Grupos e subcategorias

Uma categoria pode ser um **grupo**: uma pasta expansível na sidebar que só organiza.

- Cria-se no mesmo formulário, escolhendo **Grupo** no campo *Tipo*. Não tem conteúdo, só nome, ícone, cor e posição.
- Para meter categorias dentro: **arrasta o item para cima do grupo** (aparece um contorno tracejado) ou escolhe o grupo no campo *Dentro de* ao editar a categoria.
- O chevron abre e fecha o grupo; o estado fica gravado em `categories.json` (`collapsed`).
- Grupos podem conter grupos, mas nunca a si próprios, nem um qualquer dos seus descendentes.
- Eliminar um grupo elimina também tudo o que está dentro, com os `.html` associados. O diálogo diz quantas categorias vão com ele.
- `Alt+N` conta só as categorias que abrem vista (a numeração não muda quando fechas um grupo) e `Ctrl+K` mostra o caminho (`ADM / Framework`).

### Tipos de categoria

**HTML local** — duas origens no formulário:
1. *Colar código*: colas o HTML completo num `<textarea>`; ao guardar é escrito um novo ficheiro em `html/`.
2. *Ficheiro*: abre o explorador nativo do Windows. Aceita um `.html` de **qualquer pasta** (Downloads, Ambiente de Trabalho): se estiver fora de `html/`, é copiado para lá; se já estiver dentro, é usado no sítio, incluindo subpastas.

Também podes **arrastar um `.html` para cima da sidebar** e a categoria é criada com o nome do ficheiro; depois editas título, ícone e cor.

Ao editar uma categoria HTML, escolher outro ficheiro **substitui** o HTML: a categoria mantém id, título, ícone, cor e posição, e o ficheiro antigo é apagado (se mais nenhuma categoria o usar).

### Como as categorias HTML são servidas

Cada categoria é um documento servido pelo protocolo interno `mist-app://category/<id>/`, a partir de `userData/html/`:

- **Caminhos relativos funcionam**: a ferramenta pode carregar `./style.css`, `./app.js`, `./img/logo.png` ou `./dados.json` ao lado do ficheiro. Subpastas também.
- O HTML é lido do disco a cada pedido (`cache-control: no-store`), por isso editar o ficheiro fora da app reflete-se no próximo recarregar.
- A categoria fica **cross-origin** em relação ao shell: não alcança `parent.mist`, e cada uma tem o seu próprio `localStorage`.
- O shim de clipboard continua a ser injetado no HTML servido.

**Link externo** — colas um URL `http(s)://` e escolhes **como abre**, no campo *Ao abrir esta categoria*:

| Modo | O que acontece ao selecionar a categoria |
|---|---|
| **Na app** (omissão) | abre logo dentro da app: `<webview>` dedicado no desktop, WebView nativa no Android |
| **No browser** | abre logo no navegador do sistema; fica um cartão com "Abrir outra vez" |
| **Perguntar** | mostra sempre o cartão com as opções *Abrir dentro da app* / *Abrir no navegador* / *Editar* |

Se a página falhar, aparece um cartão com "Tentar de novo" e "Editar categoria".

### Ícone e cor

Cada categoria tem `title`, `subtitle`, `icon` e `color`.

No formulário, o ícone já não é um campo de texto: abre um seletor com **38 ícones de exemplo** (pré-visualização em grelha), **pesquisa por nome/palavra** (`trad`, `mapa`, `loja`…), pré-visualização ao vivo e um **color picker** (roda nativa + campo hexadecimal + botão `tema` para voltar à cor da sidebar).

- A cor fica gravada por categoria (`#rrggbb`) e é aplicada só ao ícone, na sidebar; o texto continua com as cores do tema e o estado ativo.
- Sem cor escolhida, o ícone herda a cor do tema.
- Quem quiser um SVG próprio continua a poder colá-lo em **SVG personalizado** (dentro do seletor); o main sanitiza-o — sem `<script>`, sem atributos `on*`, sem `javascript:`.

---

## Estrutura

```
mist-toolkit/
├── package.json
├── electron-builder.yml
├── build/icon.ico                # ícone placeholder gerado (MIST)
├── resources/seed/
│   ├── categories.json           # as 5 categorias iniciais
│   └── html/*.html               # as 5 ferramentas extraídas do HTML original
├── src/
│   ├── main/
│   │   ├── main.js               # janela, segurança, ciclo de vida
│   │   ├── menu.js               # menu nativo
│   │   ├── categories-store.js   # JSON + pasta html/, escrita atómica
│   │   ├── ipc-handlers.js       # todos os canais IPC, validados
│   │   ├── shortcuts.js          # Alt+1..9 (mesmo dentro de iframe/webview)
│   │   ├── category-protocol.js  # mist-app:// (serve as categorias de html/)
│   │   ├── shim.js               # shim de clipboard injetado no HTML servido
│   │   └── downloads.js          # will-download: Guardar como + toasts
│   ├── preload/preload.js        # contextBridge → window.mist
│   └── renderer/
│       ├── index.html
│       ├── renderer.js
│       ├── mobile.js             # camada Android (no-op no desktop)
│       └── style.css             # CSS original + CRUD + gaveta móvel
├── android/                      # app Android (WebView + bridge nativo)
│   ├── app/build.gradle          # copia src/renderer e resources/seed/html para os assets
│   ├── app/src/main/java/com/mist/toolkit/
│   │   ├── MainActivity.java     # WebView, seletor de ficheiros/pastas, back
│   │   ├── AssetRouter.java      # serve a app em https://appassets.androidplatform.net
│   │   ├── MistBridge.java       # @JavascriptInterface (estado, ficheiros, downloads)
│   │   └── Saf.java              # ler/escrever/apagar em pastas escolhidas (SAF)
│   ├── app/src/main/assets/shim/mobile-shim.js
│   └── keystore/                 # assinatura estável do APK
├── test/smoke.js                 # 22 verificações end-to-end
├── scripts/publish-github.js     # repo + build + release com o .exe
└── .github/workflows/build-release.yml
```

### Canais IPC

| Canal | Função |
|---|---|
| `categories:list` | listar categorias |
| `categories:save` | criar/editar (grava JSON e escreve o `.html` colado, se aplicável) |
| `categories:delete` | eliminar (+ o `.html` associado, se já ninguém o usar) |
| `categories:move` | mover para dentro/fora de um grupo e posicionar entre irmãos |
| `categories:set-collapsed` | guardar o aberto/fechado de um grupo |
| `categories:reorder` | gravar uma ordem completa (legado) |
| `dialog:pick-html-file` | explorador nativo; copia o `.html` escolhido para `html/` |
| `fs:read-html` | ler o `.html` de uma categoria (pré-check antes de montar a vista) |
| `categories:import-files` | criar categorias a partir de `.html` largados na sidebar |
| `app:open-data-folder` | abrir a pasta de dados |
| `settings:get` | ler preferências (página inicial) |
| `settings:save` | gravar preferências |
| `app:open-external` | abrir um URL no navegador do sistema (modo *No browser*) |

---

## Downloads

As ferramentas podem gerar ficheiros (listas, `.lua`, `.txt`, JSON) e os sites das categorias Link também podem ter botões de download. O processo main trata disso em `src/main/downloads.js`:

- Ao iniciar um download abre o diálogo nativo **Guardar como**, já na pasta de transferências e com o nome sugerido pela página. Descarregar nunca fica silencioso.
- Se a página usar `Blob` + `<a download>`, `Content-Disposition: attachment` ou `window.open` para um ficheiro, o pedido passa pelo `session.on('will-download')` e é apanhado da mesma forma — tanto nos `<iframe>` das categorias HTML como nos `<webview>` das categorias Link.
- No fim aparece um toast na app com **Abrir pasta** (`shell.showItemInFolder`). Só caminhos guardados nesta sessão podem ser revelados.
- Cancelar o diálogo cancela o download; um download falhado gera um toast de erro com o motivo.
- `MIST_DOWNLOAD_AUTOSAVE=1` salta o diálogo e guarda na pasta de transferências com nome único (`lista (1).txt`); é o modo usado pelo smoke test.

## Segurança

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: true`.
- Nenhum `fs`/Node no renderer: só `window.mist` via `contextBridge`.
- Todas as entradas IPC são validadas no main: títulos, tipos, URLs (`http`/`https` apenas), tamanho máximo do HTML (8 MB), ícones sanitizados.
- Caminhos de ficheiros resolvidos e limitados à pasta `html/` (sem `..`, sem absolutos, só `.html`/`.htm`).
- Webviews sem `preload` e sem Node; navegação para fora do ficheiro local é bloqueada.
- O shell tem CSP restrito (`default-src 'none'`), porque as categorias já não herdam a política: são documentos servidos por `mist-app://` e podem carregar CDNs (o Image Finder usa `@fontsource` de `cdn.jsdelivr.net`).
- Isolamento: as categorias são cross-origin em relação ao shell (verificado em `test/smoke.js`), não alcançam `parent.mist`, e o único canal que têm com o main é o protocolo, que serve ficheiros de `html/` e recusa tudo o resto.
- `categories.json` tem backup: cada escrita guarda a versão anterior em `categories.json.bak`. Se o ficheiro principal ficar inválido, é renomeado para `categories.json.corrupt-<data>.json`, o backup é recuperado e a app avisa no arranque.
- Downloads são decididos no main: o renderer só recebe eventos de progresso e não pode escrever ficheiros.
- O token do GitHub nunca é escrito no código, no repositório ou nos logs.

---

## Publicar no GitHub (repositório + release com o `.exe`)

1. Cria um Personal Access Token com scope `repo`.
2. Guarda-o como secret `GITHUB_TOKEN` (no Replit: *Tools → Secrets*; localmente: variável de ambiente).
3. Corre:

```bash
npm run publish:github
# ou, reutilizando um .exe já compilado:
npm run publish:github -- --skip-build
# ou, sem fazer push do código:
npm run publish:github -- --no-push
```

O script valida o token, cria o repositório `mist-toolkit` (se não existir), faz push da branch `main`, compila com `electron-builder --win`, cria a release `v<versão>` e anexa o `.exe`. Cada passo falha com mensagem explícita (token inválido, repo existente, build falhado, upload falhado).

Variáveis opcionais: `GITHUB_OWNER`, `GITHUB_REPO`, `RELEASE_TAG`, `RELEASE_NAME`.

### Releases automáticas futuras

`.github/workflows/build-release.yml` compila em `windows-latest` e publica o `.exe` sempre que criares uma tag `v*`:

```bash
git tag v1.0.1 && git push origin v1.0.1
```

Também pode ser lançado à mão (workflow_dispatch) indicando a tag.

---

## Testes

```bash
# Linux headless
xvfb-run -a npx electron --no-sandbox test/smoke.js
# Windows
npx electron test/smoke.js
```

O smoke test arranca o renderer num `userData` temporário e verifica 22 pontos: API do preload, seed das 5 categorias, sidebar, iframe carregado com o título certo, `Alt+2`, menu nativo a abrir o formulário, criação de categoria HTML (ficheiro escrito em `html/`), `fs:read-html`, reorder, eliminação (+ ficheiro apagado), rejeição de `javascript:` em links, criação de categoria Link com webview a abrir `example.com`, e o `categories.json` final.

---

## Notas

- Sem auto-update: instalador NSIS simples (`oneClick: false`, escolha de pasta, atalhos no ambiente de trabalho e menu Iniciar).
- O instalador não está assinado digitalmente; o Windows SmartScreen vai avisar na primeira execução.
- O ícone é um placeholder gerado (`build/icon.ico` e `build/icon.png`); substitui ambos para usar o teu.
