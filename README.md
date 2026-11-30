# BRIP

**Branqueamento Retangular de Imagens em PDF.** Altera os píxeis das imagens de um PDF e permite escolher os restantes elementos a conservar. O processamento decorre no computador do utilizador, sem enviar documentos.

## Utilização

- [Abrir a aplicação](https://joseluisbb.github.io/BRIP/).
- [Descarregar BRIP.html para usar sem Internet](https://github.com/joseluisbb/BRIP/raw/refs/heads/main/dist/BRIP.html). Guardar e abrir num navegador moderno; não é necessário instalar dependências.

1. Selecionar ou arrastar um PDF, ou experimentar o exemplo incluído.
2. Definir `esquerda,topo,direita,fundo` em percentagem, um retângulo por linha, ou desenhar vários retângulos.
3. Percorrer as páginas e confirmar todas as áreas.
4. Escolher os **Elementos a conservar**. Todos os elementos encontrados começam selecionados.
5. Clicar em **Gerar PDF**, depois em **Guardar PDF**.

O original não é alterado. O resultado chama-se `nome-original-BRIP.pdf`.

## Coordenadas

A origem é o canto superior esquerdo da página apresentada, incluindo rotação e CropBox. O eixo horizontal cresce para a direita; o vertical, para baixo. Usar ponto nas casas decimais.

| Coordenadas | Área |
| --- | --- |
| `0,0,100,100` | Toda a página |
| `0,0,100,25` | Quarto superior da altura, a toda a largura |
| `0,0,25,50` | Canto superior esquerdo: 25% da largura e 50% da altura |
| `45,45,55,55` | Centro: 10% da largura e 10% da altura |

Todos os retângulos proporcionais são aplicados a todas as páginas. A referência é a área visível da página, que pode incluir margens à volta da digitalização.

### Criar, mover e remover retângulos

- A caixa de coordenadas aceita várias linhas, uma por retângulo. Linhas vazias são ignoradas; linhas inválidas são identificadas e impedem gerar o PDF até serem corrigidas.
- Arrastar fora dos retângulos acrescenta um novo à lista. **Novo retângulo** permite desenhar também por cima de áreas existentes.
- Clicar num retângulo seleciona-o e mostra quatro pegas laterais. Arrastar o interior move-o, sem alterar o seu tamanho nem os restantes; arrastar qualquer lado permite redimensioná-lo. Os movimentos ficam limitados à página. As setas também permitem movê-lo, com passo maior usando Shift.
- As coordenadas da respetiva linha acompanham o movimento e o redimensionamento. Também podem ser editadas diretamente. O rato não apaga retângulos. Para remover um retângulo, apagar essa linha. Os números na pré-visualização correspondem aos números das linhas.
- Esc cancela apenas o gesto em curso, restaurando a lista anterior. Rato, caneta e toque usam os mesmos gestos.

## Branqueamento direto

O BRIP localiza imagens XObject nos fluxos das páginas e formulários gráficos, transforma todos os retângulos da página para as coordenadas de cada imagem e substitui os píxeis abrangidos por branco opaco. Incorpora a imagem alterada com compressão adaptada ao conteúdo, mantendo a resolução original. As ocorrências reutilizadas são tratadas separadamente, incluindo em páginas rodadas.

Não se sobrepõe um retângulo removível à imagem. O PDF é reescrito por completo, sem atualização incremental. Os objetos sem referências são eliminados, incluindo imagens substituídas que já não sejam usadas noutro local. Uma imagem usada por uma ocorrência não abrangida é mantida para essa ocorrência.

As imagens **stencil (ImageMask)** também são suportadas, incluindo a interpretação invertida de bits. Os bits abrangidos são definitivamente apagados da máscara; uma segunda máscara de 1 bit, pintada a branco opaco, fornece apenas a área branca. Fora da área, a máscara mantém a cor, o padrão e a transparência herdados do documento. Mesmo retirando a máscara branca, os bits apagados não podem ser recuperados da máscara alterada. Mantêm-se sempre as dimensões em píxeis e a resolução das máscaras também é identificada.

As páginas não são rasterizadas por inteiro. As caixas de página, rotação, texto, vetores e outros objetos conservados mantêm-se. Nas imagens alteradas, a compressão, o espaço de cor e a profundidade de cor podem mudar na descodificação e reencodificação; não se promete identidade binária.

**Só as imagens são branqueadas.** OCR, texto, camadas, miniaturas e anexos selecionados podem continuar a conter ou mostrar informação sobre a área. Um original incluído como anexo não é editado. A aplicação indica quantas imagens alterou e quantas páginas não tinham imagem intersectada. Texto e vetores não são rasterizados implicitamente para os branquear.

## Escolha dos elementos

A lista inclui os elementos encontrados, com caixas individuais:

- Texto e OCR, visível e invisível em conjunto; não inclui letras que sejam píxeis de imagens.
- Camadas opcionais OCG, pelo nome.
- Campos Info, incluindo campos personalizados e os valores.
- Metadados XMP: propriedades RDF de primeiro nível e atributos; estruturas aninhadas são tratadas em conjunto. Pacotes não separáveis têm uma opção de pacote completo.
- Campos de formulário; XFA como pacote completo.
- Campos de assinatura, certificações Perms e dados de validação DSS.
- Anotações, comentários e ligações por página.
- Anexos, marcadores, estrutura de acessibilidade, rótulos de página, miniaturas e ações de documento.

Há botões **Selecionar todos** e **Desmarcar todos**. Elementos fora das categorias apresentadas são conservados. A lista não é uma inspeção forense de todas as extensões privadas possíveis do formato PDF.

### Assinaturas históricas

O utilizador pode conservar os campos assinados, as aparências, os dados criptográficos e os campos vazios. Uma assinatura não é eliminada apenas por ficar inválida. A alteração do conteúdo e a reescrita impedem a assinatura anterior de validar o novo PDF; os dados conservados servem para referência histórica. O BRIP não assina novamente nem simula uma assinatura válida.

O exemplo inclui uma assinatura **fictícia**, sem certificado válido, para demonstrar esta opção. Conservar separadamente o original para validar a assinatura original.

## Compressão e tamanho do resultado

- Imagens opacas estritamente a preto e branco são guardadas com **1 bit por píxel**, comprimido sem perdas. Não se aplica limiar nem se eliminam tons intermédios.
- Imagens opacas em tons de cinzento usam **8 bits por píxel**, sem canais de cor redundantes. As restantes imagens usam cor ou transparência sem perdas.
- Imagens originalmente JPEG podem voltar a JPEG com qualidade alta (92% no codificador do navegador), quando isso produz menos bytes que a alternativa sem perdas. Isto pode introduzir pequenas diferenças fora das áreas brancas. Imagens que não eram JPEG não passam a compressão com perdas.
- Os píxeis selecionados são apagados antes da compressão JPEG. Uma máscara compacta adicional garante branco exato na área, evitando artefactos JPEG nos limites; não contém a imagem original.
- As máscaras stencil e as máscaras brancas usam 1 bit por píxel. A estrutura interna do PDF também é comprimida.
- Mantêm-se as dimensões das imagens e das páginas. A compressão original CCITT/JBIG2 não é reproduzida: imagens desses tipos passam a compressão Flate sem perdas de 1 bit, pelo que o resultado ainda pode ser maior. Não há garantia de um ficheiro menor em todos os documentos.

## Resolução e limitações

- O novo PDF conserva sempre a largura e altura em píxeis das imagens alteradas. Não há opção de alterar a resolução. As dimensões físicas e as rotações das páginas são conservadas.
- A resolução efetiva da página atual é mostrada a partir dos píxeis e do tamanho físico das imagens. Havendo várias, mostra-se a maior em cada eixo.
- Limite por imagem: 24 milhões de píxeis e 8192 píxeis por lado. A aplicação não reduz a resolução: informa quando não consegue processar uma imagem dentro desses limites.
- PDFs encriptados e imagens inline ainda não são suportados. Conteúdo malformado e seleções de camadas inseparáveis são recusados com mensagem, sem disponibilizar um PDF parcial.
- Imagens em padrões gráficos e aparências de anotações não são o alvo do branqueamento das imagens das páginas.
- Pode ser necessário conservar em conjunto camadas com conteúdo partilhado; a aplicação informa quando não consegue separar a seleção.
- Documentos extensos podem exceder a memória do navegador e o tamanho do resultado pode aumentar.

## Privacidade

Sem envio de PDFs, telemetria, fontes remotas ou processamento num servidor. A política de segurança bloqueia chamadas de rede. JavaScript e ações do PDF não são executados pelo BRIP.

## Desenvolvimento

TypeScript, HTML e CSS. Node.js 24+ apenas para desenvolvimento:

```sh
npm ci
npm run check
npm test
npm run build
npm run dev
```

Abrir `http://127.0.0.1:4173`. A compilação produz `dist/index.html` e `dist/BRIP.html` autónomos, avisos de bibliotecas e uma cópia em `docs/`. GitHub Pages: branch `main`, pasta `/docs`.

Testes de píxeis de PDFs gerados, dimensões, rotação, eliminação de objetos antigos, conservação de OCR/metadados/assinaturas históricas e exclusão seletiva. Incluem máscaras stencil com cores, padrões, transparência, mistura e Decode invertido, verificando tanto o branco opaco como a eliminação efetiva dos bits e a conservação do exterior. Dependências fixadas no `package-lock.json`.

## Licença

MIT para o BRIP. Bibliotecas com as próprias licenças: [THIRD-PARTY-LICENSES.txt](dist/THIRD-PARTY-LICENSES.txt). Projeto público e aplicação sem autenticação.
