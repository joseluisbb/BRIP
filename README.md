# BRIP

**Branqueamento Retangular de Imagens em PDF** — uma aplicação em português que substitui uma área retangular por branco em todas as páginas de um PDF. Funciona no navegador, inteiramente no computador do utilizador, sem carregar documentos para servidores.

## Utilizar

- **Online:** depois de ativar o GitHub Pages (instruções abaixo), abrir [BRIP](https://joseluisbb.github.io/BRIP/).
- **Sem Internet:** descarregar [BRIP.html](https://github.com/joseluisbb/BRIP/raw/refs/heads/main/dist/BRIP.html), guardar o ficheiro e abri-lo com dois cliques num navegador moderno. Na página `dist/BRIP.html` do GitHub, também é possível usar o botão de descarregar o ficheiro original.

Não é necessário instalar Node.js, Python, extensões nem programas de edição de PDF. As dependências estão incluídas no HTML. Windows, macOS e Linux com Chrome, Edge ou Firefox recentes são os destinos previstos. Os navegadores e dispositivos impõem limites de memória.

1. Selecionar ou arrastar o PDF.
2. Indicar `esquerda,topo,direita,fundo` em percentagem, ou desenhar na pré-visualização.
3. Percorrer as páginas para confirmar a área e escolher a resolução.
4. Clicar em **Gerar PDF** e depois **Guardar PDF**.

O resultado tem o nome `nome-original-BRIP.pdf`. O original não é alterado.

## Coordenadas

A origem é o canto superior esquerdo da página tal como é apresentada, incluindo a rotação da página. O eixo horizontal cresce para a direita e o vertical para baixo. Os valores vão de 0 a 100. Usar **ponto** para casas decimais.

| Coordenadas | Área |
| --- | --- |
| `0,0,100,100` | Página inteira |
| `0,0,100,25` | Quarto superior da altura, a toda a largura |
| `0,0,25,50` | Canto superior esquerdo: 25% da largura e 50% da altura |
| `45,45,55,55` | Centro: 10% da largura e 10% da altura |

O mesmo retângulo proporcional é aplicado a todas as páginas, mesmo quando têm dimensões diferentes. As coordenadas referem-se à área visível da página PDF, que pode incluir margens à volta da imagem digitalizada.

## Como o conteúdo é eliminado

O PDF.js renderiza cada página numa imagem. O BRIP substitui por branco todos os píxeis abrangidos pelo retângulo, arredondando os limites para fora, e incorpora **apenas a imagem já alterada** num documento novo com pdf-lib. Usa PNG sem perdas. Os objetos, as imagens originais e uma eventual camada OCR não são copiados para o resultado.

O novo PDF fica composto por imagens: perde texto pesquisável, ligações, marcadores, formulários e assinaturas digitais. As dimensões visíveis das páginas são preservadas. O PDF original continua a conter o conteúdo original e deve ser guardado ou tratado separadamente.

## Resolução e limites

- 150, 200 ou 300 píxeis por polegada (ppp). A opção predefinida é 200 ppp.
- Há uma nova rasterização: a resolução pode diferir da digitalização original e o tamanho do ficheiro pode aumentar.
- Para páginas muito grandes, a resolução é reduzida para um máximo de 24 milhões de píxeis e 8192 píxeis por lado. A aplicação informa quando isso acontece.
- O processamento é sequencial para limitar o uso de memória, mas o PDF final é construído em memória. Documentos muito extensos podem exceder a capacidade do navegador; nesse caso, reduzir a resolução ou dividir o documento.
- PDFs com palavra-passe não são suportados nesta versão.
- Sem telemetria, fontes remotas ou chamadas de rede durante o processamento. A política de segurança bloqueia ligações de rede a partir da aplicação.

## Desenvolvimento

O código da aplicação é TypeScript, HTML e CSS. Node.js 24 ou mais recente é necessário apenas para desenvolver/compilar, não para utilizar.

```sh
npm ci
npm run check
npm test
npm run build
npm run dev
```

Abrir `http://127.0.0.1:4173`. O comando de compilação produz `dist/index.html` e `dist/BRIP.html`, equivalentes e autónomos, e os avisos das bibliotecas em `dist/THIRD-PARTY-LICENSES.txt`.

As versões das dependências estão fixadas no `package-lock.json`. Para publicar no GitHub Pages, selecionar **Deploy from a branch**, branch `main`, pasta `/docs`. O projeto mantém uma cópia da versão compilada nessa pasta.

## Licença

MIT para o BRIP. As bibliotecas mantêm as suas próprias licenças; consultar [THIRD-PARTY-LICENSES.txt](dist/THIRD-PARTY-LICENSES.txt). Não há autenticação nem restrições de acesso na aplicação.
