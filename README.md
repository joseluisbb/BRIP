# BRIP

**Branqueamento Retangular de Imagens em PDF.** Altera os píxeis das imagens de um PDF e permite escolher os restantes elementos a conservar. O processamento decorre no computador do utilizador, sem enviar documentos.

## Utilização

- [Abrir a aplicação](https://joseluisbb.github.io/BRIP/).
- [Descarregar BRIP.html para usar sem Internet](https://github.com/joseluisbb/BRIP/raw/refs/heads/main/dist/BRIP.html). Guardar e abrir num navegador moderno; não é necessário instalar dependências.

1. Selecionar ou arrastar um PDF, ou experimentar o exemplo incluído.
2. Definir `esquerda,topo,direita,fundo` em percentagem, ou desenhar o retângulo.
3. Percorrer as páginas e confirmar a área.
4. Escolher os **Elementos a conservar**. Todos os elementos encontrados começam selecionados.
5. Clicar em **Gerar PDF**, depois em **Guardar PDF**.

O original não é alterado. O resultado chama-se `nome-original-BRIP.pdf`.

## Extrair texto por OCR

O segundo retângulo é independente da área branca. Define as coordenadas em **Área para extrair texto (OCR)** ou escolhe **Área OCR (azul)** na pré-visualização e desenha, move ou ajusta os quatro lados. Escolhe português, inglês ou ambos e clica em **Extrair texto para TXT**, depois em **Guardar TXT**.

O ficheiro `nome-original-OCR.txt` contém o texto da área indicada em todas as páginas, separado por número de página, em UTF-8 com BOM para compatibilidade com o Windows. A extração usa sempre o PDF original, antes do branqueamento, e pode ser feita sem gerar um novo PDF. As escolhas de elementos a conservar aplicam-se apenas ao PDF de saída.

O motor Tesseract.js, o WASM e os modelos linguísticos estão incluídos no HTML; não há pedidos à Internet nem instalação. O OCR renderiza apenas a região necessária, normalmente a 300 ppp, reduzindo a resolução para áreas que ultrapassem 16 milhões de píxeis. A qualidade depende da digitalização e do idioma; é necessário rever o texto reconhecido. A extração pode ser cancelada.

## Coordenadas

A origem é o canto superior esquerdo da página apresentada, incluindo rotação e CropBox. O eixo horizontal cresce para a direita; o vertical, para baixo. Usar ponto nas casas decimais.

| Coordenadas | Área |
| --- | --- |
| `0,0,100,100` | Toda a página |
| `0,0,100,25` | Quarto superior da altura, a toda a largura |
| `0,0,25,50` | Canto superior esquerdo: 25% da largura e 50% da altura |
| `45,45,55,55` | Centro: 10% da largura e 10% da altura |

O mesmo retângulo proporcional é aplicado a todas as páginas. A referência é a área visível da página, que pode incluir margens à volta da digitalização.

### Ajustar visualmente o retângulo

- Arrastar o interior para mover, mantendo a largura e a altura.
- Arrastar qualquer ponto dos quatro lados para esticar ou encolher. As pegas assinalam os lados e o cursor indica a direção do ajuste.
- Arrastar fora da seleção para desenhar outra, ou usar **Novo retângulo** para desenhar em qualquer ponto da página, incluindo dentro da seleção atual.
- As coordenadas em percentagem são atualizadas durante o movimento. O retângulo fica limitado à página e os lados não podem atravessar o lado oposto.
- Com o retângulo focado, as setas movem-no; com uma pega focada, as setas ajustam esse lado. O passo é 0,1 ponto percentual, ou 1 com Shift.
- Esc cancela o gesto e repõe as coordenadas anteriores. Rato, caneta e toque usam os mesmos gestos.

## Branqueamento direto

O BRIP localiza imagens XObject nos fluxos das páginas e formulários gráficos, transforma o retângulo da página para as coordenadas de cada imagem e substitui os píxeis abrangidos por branco opaco. Incorpora a imagem alterada com PNG sem perdas. As ocorrências reutilizadas são tratadas separadamente, incluindo em páginas rodadas.

Não se sobrepõe um retângulo removível à imagem. O PDF é reescrito por completo, sem atualização incremental. Os objetos sem referências são eliminados, incluindo imagens substituídas que já não sejam usadas noutro local. Uma imagem usada por uma ocorrência não abrangida é mantida para essa ocorrência.

As imagens **stencil (ImageMask)** também são suportadas, incluindo a interpretação invertida de bits. Os bits abrangidos são definitivamente apagados da máscara; uma imagem adicional fornece apenas os píxeis brancos opacos nessa área. Fora da área, a máscara mantém a cor, o padrão e a transparência herdados do documento. Mesmo retirando a imagem branca, os bits apagados não podem ser recuperados da máscara alterada. «Original» mantém as dimensões em píxeis e a resolução das máscaras também é identificada.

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

## Resolução e limitações

- **Original**, por omissão, conserva a largura e altura em píxeis das imagens alteradas, sem exigir escolher ppp.
- A resolução efetiva da página atual é mostrada a partir dos píxeis e do tamanho físico das imagens. Havendo várias, mostra-se a maior em cada eixo.
- 72, 96, 120, 150, 200 e 300 ppp redimensionam apenas as imagens intersectadas.
- Limite por imagem: 24 milhões de píxeis e 8192 píxeis por lado. Em «Original», a aplicação não reduz silenciosamente: informa e sugere uma resolução inferior.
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
