# Gerador de vídeo 3D (EG)

Página estática: suba fotos de um imóvel e gere um vídeo vertical (1080×1920) com movimento de câmera em 3D.
A profundidade de cada foto é lida no próprio navegador com Depth Anything V2 small (transformers.js), sem enviar as fotos a nenhum servidor.

- `index.html`, `app.js`: interface, malha WebGL2 e gravação (MediaRecorder)
- `video-musica.js`: trilhas lo-fi originais geradas no navegador
- transformers.js 4.3.2 vem do jsDelivr · `ort/`: ONNX Runtime Web (wasm)
