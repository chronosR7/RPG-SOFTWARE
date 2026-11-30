# Crônicas da Costa

Aplicação local para a campanha **Tesouro da Rainha Dragão**. A entrada é uma seleção de personagem sem login; confirmar uma escolha abre a mesa já com essa identidade.

## Tecnologias

- React 19 e Vite 8
- Tailwind CSS 4 para o pipeline de estilos
- Motion para animações de interface e profundidade
- Lucide para os ícones

As imagens de seleção são cópias JPEG otimizadas das artes originais. Os arquivos originais continuam em `Imagens/Tela de Seleção`.

## Rodar no Windows

Node.js LTS fica instalado no perfil do usuário em `%LOCALAPPDATA%\CodexTools\node-v26.13.1`. Abra o terminal na pasta do projeto e rode:

```powershell
npm.cmd install
npm.cmd run dev
```

O Vite mostra o endereço local, normalmente `http://localhost:5173/`.

Para gerar e pré-visualizar a versão de produção:

```powershell
npm.cmd run build
npm.cmd run preview
```

## Páginas

- `/` — escolha Diana, Sapolino, Soulrak ou Mestre.
- `/mesa.html?personagem=diana` — mesa com a identidade selecionada. Os valores de personagem ainda são dados de demonstração e permanecem sem estatísticas até serem definidos.

## Trilha sincronizada

A trilha agora usa o servidor Node incluído no projeto. Rode `npm run dev` (ou `npm run preview` depois do build); mantenha esse processo aberto durante a sessão. Mestre e jogadores precisam abrir o mesmo endereço público do servidor. Para acesso pela internet, hospede a aplicação num serviço Node que aceite WebSockets; hospedagem apenas de arquivos estáticos não sincroniza a campanha.

O Mestre cola o link e controla play/pause no YouTube. Cada jogador precisa tocar em **Ativar som** uma vez para permitir áudio no navegador. O mini-player do YouTube permanece visível e com os controles padrão em cada mesa conectada.

## Mapa interativo de Greenest

O mapa de Greenest usa uma base limpa, sem fogo impresso, e recebe efeitos de incêndio, neblina e chuva por camadas. O Mestre pode apagar/reacender focos individuais, adicionar destroços em áreas clicadas, reparar áreas e restaurar o cenário. Os jogadores movem apenas o próprio pin; Mestre pode mover todos. Alterações do mapa e posições sincronizam pelo WebSocket do servidor. Os sons são um ambiente procedural local, ativado por cada pessoa no botão de áudio; o Mestre pode silenciá-lo para toda a mesa.
