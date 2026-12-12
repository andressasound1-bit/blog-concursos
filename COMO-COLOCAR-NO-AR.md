# Como colocar o blog no ar

O blog publica sozinho 5 artigos por dia (7h, 10h, 13h, 16h e 19h, horário de Brasília) usando o GitHub, de graça.

## 1. Criar a conta e o repositório (5 min)

1. Crie uma conta em https://github.com (gratuita).
2. Clique em **New repository**, dê o nome `blog-concursos`, deixe **Public** e crie.
3. Envie os arquivos desta pasta para o repositório (o Claude pode fazer isso por você com `git push`).

## 2. Ajustar o config.json

- `siteName`: nome do blog.
- `siteUrl`: troque `SEU-USUARIO` pelo seu usuário do GitHub. Exemplo: `https://maria.github.io/blog-concursos`.
- `contactEmail`: seu e-mail de contato (aparece na página Contato).

Se mudar o nome do blog, troque também as imagens `assets/logo.png` e `assets/og-image.png`.

## 3. Ligar o site e o robô

1. No repositório: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Em **Actions**, clique em **Publicar artigos → Run workflow** para publicar o primeiro artigo na hora.
3. Pronto: daí em diante ele publica sozinho 5 vezes ao dia.

A IA usada por padrão é a do GitHub Models (grátis, não precisa de chave). Para usar o Gemini (grátis também):
crie uma chave em https://aistudio.google.com/apikey e salve em **Settings → Secrets and variables → Actions → New repository secret** com o nome `GEMINI_API_KEY`.

## 4. SEO: avisar o Google (10 min)

1. Entre no https://search.google.com/search-console e adicione o endereço do blog.
2. Em **Sitemaps**, envie `sitemap.xml` e `news-sitemap.xml`.

O que já vem pronto: títulos e descrições otimizados, URLs amigáveis, dados estruturados (NewsArticle, FAQ e Breadcrumb), sitemap de notícias, RSS, links internos, sumário, perguntas frequentes e site muito rápido (sem JavaScript pesado).

## 5. AdSense

**Importante:** o AdSense **não aprova** endereços `github.io`. É preciso um domínio próprio (ex.: `editalaberto.com.br`, cerca de R$ 40/ano no https://registro.br).

1. Compre o domínio e aponte para o GitHub Pages (Settings → Pages → Custom domain).
2. Troque o `siteUrl` no config.json para `https://seudominio.com.br`.
3. Espere ter **30 a 50 artigos** (cerca de 2 a 3 semanas) e peça a aprovação no https://adsense.google.com.
4. Depois de aprovado, coloque seu código (`ca-pub-...`) em `adsenseClient`. O arquivo `ads.txt` é gerado sozinho.
5. Opcional, para ganhar mais: crie blocos de anúncio no AdSense e cole os números em `adSlots`:
   - `topo`: abaixo do menu
   - `artigo1`: depois do 2º parágrafo (geralmente o que mais rende)
   - `artigo2`: no meio do artigo
   - `fimArtigo`: depois do artigo
   - `lateral`: barra lateral fixa (só no computador)
   - `lista`: no meio da lista de notícias

   Se deixar `adSlots` vazio, o AdSense usa os **anúncios automáticos**, que também funcionam bem.

## 6. Afiliados (renda extra)

Cadastre-se como afiliado de um curso preparatório (Hotmart, Kiwify ou programa próprio do curso) e coloque o link em `affiliate.url`. Uma caixa de destaque aparece em todos os artigos.

## Comandos úteis (no computador)

- `node scripts/generate.mjs --dry`: mostra qual notícia seria escolhida agora.
- `node scripts/build.mjs`: gera o site em `dist/`.
- `PREVIEW_ADS=1 node scripts/build.mjs`: gera com caixas mostrando onde ficam os anúncios.
- `node scripts/preview.mjs`: abre o site em http://localhost:4321

## Mudar a frequência

No arquivo `.github/workflows/publicar.yml`, cada linha `cron` é um horário (em UTC, 3 horas a mais que Brasília). Para 5 por dia, por exemplo, acrescente `- cron: '0 13 * * *'` (10h) e `- cron: '0 18 * * *'` (15h).
