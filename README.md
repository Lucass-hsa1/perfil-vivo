# Perfil Vivo

**[Abrir a página](https://lucasaraujo-dev.com/perfil-vivo/)**

Digite um usuário do GitHub e receba cards animados para o README do seu perfil, feitos com os dados públicos dele. Sem cadastro e
sem senha.

*Type a GitHub username, get animated SVG cards for your profile README. Cards are available in Portuguese and English.*

<table>
<tr><td><img src="docs/mar.svg" alt="Mar: cada dia é um peixe e a onda é a soma da semana"></td><td><img src="docs/cidade.svg" alt="Cidade: cada dia é um prédio"></td></tr>
<tr><td><img src="docs/disco.svg" alt="Disco: o ano numa volta, um mês por faixa"></td><td><img src="docs/album.svg" alt="Álbum de figurinhas com a foto e os números da pessoa"></td></tr>
<tr><td><img src="docs/retrato.svg" alt="Retrato em pontos com uma ficha ao lado"></td><td><img src="docs/metro.svg" alt="Metrô: cada linha é uma linguagem e cada estação um projeto"></td></tr>
</table>

São seis cards com três movimentos cada, seis conjuntos de cores, noite e dia. O álbum ainda tem cinco estilos de foto. Ao todo, 360
combinações.

## Pôr no seu perfil

1. Abra [a página](https://lucasaraujo-dev.com/perfil-vivo/), digite seu usuário e escolha os cards.
2. Baixe os arquivos e ponha a pasta `assets` no repositório do seu perfil, aquele que tem o mesmo nome do seu usuário.
3. Cole o código no `README.md`.

### Atualizar todo dia

A aba **Atualizar todo dia** da página já entrega o arquivo com as suas escolhas. Ele vai em `.github/workflows/perfil-vivo.yml`:

```yaml
- uses: actions/checkout@v6
- uses: Lucass-hsa1/perfil-vivo@v1
  with:
    cards: 'mar, cidade:neve, album'
    cor: asfalto
```

| Campo | Padrão | O que aceita |
|---|---|---|
| `usuario` | dono do repositório | qualquer usuário público |
| `cards` | os seis | `mar`, `cidade`, `disco`, `album`, `retrato`, `metro`, com `:movimento` se quiser |
| `cor` | `porto` | `porto`, `mata`, `uva`, `tijolo`, `asfalto`, `jornal` |
| `foto` | `vitral` | `vitral`, `cartaz`, `reticula`, `gravura`, `bordado` |
| `luz` | `ambas` | `ambas` (acompanha o tema de quem lê), `dia`, `noite` |
| `idioma` | `pt` | `pt`, `en` |
| `pasta` | `assets` | pasta dentro do repositório |
| `readme` | `README.md` | arquivo com as marcas, ou `nenhum` |

Movimentos: mar `navegar` `tempestade` `mergulho`, cidade `transito` `fogos` `neve`, disco `tocar` `equalizador` `arranhar`, álbum
`colar` `virar` `brilho`, retrato `sintonizar` `montar` `varrer`, metrô `trens` `rush` `obra`.

No README, a Action só mexe no que está entre `perfil-vivo:inicio` e `perfil-vivo:fim`. Ela grava os arquivos, e quem faz o commit é o
último passo do workflow, que você pode ler e mudar. O token é o do próprio workflow e serve para aumentar o limite de consultas. Nunca
use um com acesso a repositório privado.

## Por dentro

O botão amarelo da página abre a tampa: mostra as quatro etapas do motor com tempo, tamanho e quantidade medidos na hora, e o desenho
em cada uma delas. Clique num prédio, num peixe ou numa estação para seguir aquele dado do número cru até o SVG animado.

![Uma página e uma Action usam a mesma coleta e o mesmo motor](docs/arquitetura.svg)

| Pacote | O que faz |
|---|---|
| [`packages/motor`](packages/motor) | Perfil entra, SVG sai. Não tem dependências. |
| [`packages/coleta`](packages/coleta) | Busca perfil, projetos e calendário e explica cada falha. |
| [`packages/por-dentro`](packages/por-dentro) | O painel amarelo. Não conhece cards, serve para outros projetos. |
| [`packages/acao`](packages/acao) | A Action. |
| [`apps/pagina`](apps/pagina) | A página. |

### Usar o motor no seu código

```ts
import { coletar } from 'perfil-vivo-coleta';
import { gerar } from 'perfil-vivo-motor';

const { perfil } = await coletar('octocat');
const svg = gerar('cidade', perfil, { movimento: 'neve', cor: 'asfalto', tema: 'noite' });
```

Sem `perfil.foto`, o álbum e o retrato desenham um bicho a partir do login. Para usar a foto, abra a imagem no seu ambiente e passe os
pontos por `pontilhar`.

## Decisões

**O motor não usa rede, relógio nem sorteio solto.** A mesma entrada dá sempre os mesmos bytes. Por isso a Action só faz commit quando
algum número mudou, e os testes comparam o resultado direto.

**SVG com CSS e SMIL, sem script.** No GitHub a imagem abre com script bloqueado e sem acesso à rede. Tudo que o card precisa vai dentro
dele.

**Letras em traços.** Como a imagem não pode carregar fonte, o motor guarda o contorno de cada letra e usa esse traço. Custa uns 300 KB
no código do motor, mas o card fica igual em todo aparelho. Letra que a tabela não tem, como japonês ou emoji, usa a fonte do aparelho.

**Altura em raiz quadrada.** Quem fez 384 contribuições num dia e 5 nos outros teria um prédio e um monte de calçada. A raiz aproxima os
dois sem trocar a ordem.

**Arte própria para celular.** Encolher um card de 1200 pixels para uma tela de 360 deixa a letra ilegível. Cada card tem uma segunda
versão de 640 pixels, escolhida pelo `<picture>`.

**O calendário vem de dois lugares.** O GitHub não deixa outra página ler o calendário dele, então a página usa a github-contributions-api.
A Action lê direto do GitHub.

**Na dúvida, a Action não toca em nada.** Ela desenha tudo antes de gravar o primeiro arquivo. Se a rede cair, se o limite acabar ou se a
foto não abrir, ela avisa o motivo e os cards de ontem continuam lá.

**Quem pede menos movimento recebe menos movimento.** Com a opção de reduzir animações ligada no aparelho, os cards ficam parados.

## Números

Medidos com `npm run medir`, com o perfil de exemplo (369 dias e 13 projetos), Node 22, num servidor Intel Xeon Skylake em uso normal. O
tempo é a mediana de 20 rodadas de cada variação, e o tamanho vai da menor à maior.

| Card | Tempo | SVG | Com gzip |
|---|---|---|---|
| Mar | 6,4 ms | 87 a 101 KB | 14 a 16 KB |
| Cidade | 19,7 ms | 157 a 174 KB | 31 a 34 KB |
| Disco | 2,9 ms | 72 a 80 KB | 14 a 15 KB |
| Álbum | 23,3 ms | 46 a 107 KB | 12 a 31 KB |
| Retrato | 27,7 ms | 41 a 44 KB | 10 KB |
| Metrô | 0,8 ms | 20 a 32 KB | 7 a 9 KB |

## Testes

```bash
npm run teste      # todos os testes
npm run ensaiar -- octocat   # o workflow inteiro, com commit e push para uma pasta temporária
```

Os testes geram todos os cards e movimentos para perfis difíceis: sem contribuição, com cem projetos, nome enorme, japonês com emoji e
textos tentando injetar código. Conferem se o SVG é bem formado, se nada aponta para fora e se o texto tem contraste. A Action é testada
no arquivo final, o mesmo que o GitHub executa, contra um GitHub de mentira que falha de propósito.

## Limites conhecidos

- Na página, o GitHub aceita 60 consultas por hora em cada endereço de internet. Passou disso, ela diz a que horas voltar.
- Só entram contribuições que aparecem no calendário público.
- Organização não tem calendário, então não gera card.
- Conferido no Chromium, no Firefox e no WebKit (o motor do Safari), em tela de computador e de celular simulada. Ainda não foi visto num iPhone de verdade.

## Licença

MIT. Fontes e bibliotecas de terceiros estão em [LICENCAS.md](LICENCAS.md).
