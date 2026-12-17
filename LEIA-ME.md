# Juiz de truco

App web que olha a mesa pela câmera, reconhece as cartas do baralho espanhol, põe cada carta no lugar do jogador, diz quem ganhou a mão, fala o resultado em português do Brasil e zera a mesa quando ela fica vazia.

## Como testar no computador

O app precisa ser aberto por um servidor (a câmera e o modelo não funcionam abrindo o arquivo direto).

    cd juiz-de-truco
    python3 -m http.server 8000

Abra http://localhost:8000 no Chrome ou no Edge.

## Como usar no celular (precisa de https)

A câmera só funciona em site com https. O jeito mais simples e grátis:

1. **Netlify Drop:** entre em https://app.netlify.com/drop e arraste a pasta `juiz-de-truco`. Em um minuto sai um link https.
2. **GitHub Pages:** crie um repositório, envie os arquivos da pasta e ligue o Pages em Settings > Pages.

Na primeira abertura o app baixa cerca de 42 MB (modelo + motor). Depois fica guardado no aparelho e abre até sem internet. No Chrome do Android dá para "Instalar app"; no iPhone, Compartilhar > "Adicionar à Tela de Início".

## Como montar a mesa

- Tripé no alto, câmera traseira olhando a mesa de cima, pegando a mesa inteira.
- Cada jogador senta de um lado. Na tela aparecem os nomes nos lados; o botão de girar (seta redonda) troca os lugares até bater com a mesa.
- Se preferir, em Ajustes dá para trocar para "pela ordem em que foi jogada".
- Em Ajustes > Câmera dá para escolher a lente mais aberta (grande-angular), se o aparelho mostrar.

## Arquivos

| Arquivo | O que é |
|---|---|
| index.html, style.css, app.js | Tela e regras do jogo |
| worker.js | Roda o reconhecimento sem travar a tela |
| model/cartas.onnx | Modelo de reconhecimento das cartas (31 MB, versão compactada int8) |
| vendor/ | ONNX Runtime Web 1.20.1 (motor que roda o modelo no navegador) |
| cards/ | Desenhos das cartas |
| sw.js, manifest.webmanifest, icons/ | Instalação no celular, uso offline e modo com vários núcleos |

## Desempenho

O modelo atual é o maior da família (YOLOv10-X). Num servidor de 2 núcleos ele leva cerca de 2,4 s por leitura; num celular bom deve ficar perto de 1 s. Para mesa com tripé isso já funciona, mas o próximo passo é treinar uma versão pequena (YOLO11n ou YOLO11s), que deve ler várias vezes por segundo e pesar uns 6 MB. Para isso precisa das fotos de treino (o conjunto tptruco/cards-wltoo no Roboflow) e de uma placa de vídeo, por exemplo no Google Colab.

## Licenças: leia antes de publicar

- **Modelo de reconhecimento:** vem do projeto https://github.com/Mateorovere/Card_Detection_Truco (Mateo Rovere). O repositório **não tem licença**, então para publicar o app (site aberto, Play Store, App Store) é preciso pedir autorização ao autor ou treinar um modelo próprio.
- **Desenhos das cartas:** Basquetteur, Wikimedia Commons, licença CC BY-SA 3.0. Pode usar com crédito (já está no app).
- **ONNX Runtime Web:** licença MIT.
- O molde de câmera + navegador seguiu a ideia do projeto https://github.com/Hamza-Asif-ai/Playing-Card-Detection-YOLOv8 (também sem licença); nenhum código dele foi copiado.

## Para levar à Play Store e à App Store

O caminho mais direto é embrulhar esta pasta com o Capacitor (https://capacitorjs.com): `npm init @capacitor/app`, copiar os arquivos para a pasta `www`, `npx cap add android` e `npx cap add ios`. Lembre de declarar a permissão de câmera (CAMERA no Android, NSCameraUsageDescription no iOS).
