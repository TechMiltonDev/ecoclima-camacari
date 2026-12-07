# EcoClima v2

Node.js + Express 5 + EJS + Tailwind (CDN) · TiDB Cloud · Vercel (serverless).

## Rotas
| Página | Descrição |
|---|---|
| `/` | Clima atual de Camaçari (com sensação térmica) |
| `/climas` | Histórico filtrável + resumo/amplitude |
| `/analises` | Amplitude diária/mensal, anomalias, sensação térmica |
| `/microclimas` | Camaçari (litoral) × Vitória da Conquista (altitude) |
| `/sazonal` | Séries mensais, acumulado do ano, tendência e flora |
| `/flora` | Guia botânico colaborativo (envio de fotos, requer login) |
| `/mapa` | Mapa Leaflet/OpenStreetMap, filtro por cidade e "perto de mim" (só plantas validadas) |
| `/validacao` | Fila de validação (papéis `validador` e `admin`) |
| `/admin` | Usuários e papéis (papel `admin`) |

API JSON: `GET /api/analises|microclimas|sazonal` (`?dias=30` ou `?desde=&ate=` ou `?ano=`),
`GET/POST /api/plantas`, `DELETE /api/plantas/:id`, `GET /api/coleta-cron`.

## Login por link no e-mail e papéis
- Não há senha nem Google: a pessoa informa o e-mail, recebe um link que vale 15 minutos e entra ao clicar. O 1º acesso cria a conta (`usuario`); contas antigas com o mesmo e-mail são reaproveitadas.
- Papéis: `usuario` (envia fotos), `validador` (aprova/rejeita registros, pode corrigir nome e descrição), `admin` (tudo + aba Admin).
- O admin cadastra o e-mail do especialista na aba **Admin**; ao entrar por esse e-mail ele já tem o papel.
- Primeiro administrador: defina `ADMIN_EMAILS` (vira admin no 1º login).
- Fluxo da planta: enviada → **pendente** → validador **aprova** (aparece no guia, mapa e análises sazonais) ou **rejeita** com motivo (o autor vê). Ninguém valida o próprio registro (exceto admin).
- Papel e situação "ativo" são conferidos no banco a cada ação sensível (não só no cookie).

### Configurar o envio de e-mail (sem Google Cloud Console)
Qualquer SMTP serve. O mais simples é uma conta Gmail comum: ative a verificação em 2 etapas, crie uma *Senha de app* em <https://myaccount.google.com/apppasswords> e preencha `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (veja `.env.example`). Limite do Gmail: ~500 e-mails/dia, suficiente para o TCC.

## Créditos e fontes
- Os dados climáticos atuais (temperatura, umidade, vento, sensação) são coletados do site **[Climatempo](https://www.climatempo.com.br)**, que é a fonte e detém os direitos sobre essas informações. Os registros iniciais/testes (`teste.js`) vieram do **[O Tempo](https://www.otempo.com.br/tempo)**. O projeto é acadêmico (TCC) e sem fins lucrativos; o crédito aparece no rodapé do site.
- Cada cidade precisa do `climatempoId` em `src/config/cidades.js` (o número na URL da cidade no Climatempo).
- Fotos hospedadas no [ImgBB](https://imgbb.com).

## Deploy na Vercel
1. Configure as variáveis de `.env.example` em *Project → Settings → Environment Variables*.
2. Faça o deploy. As tabelas `usuarios`, `previsoes_historicas` e `plantas_registros` são criadas no 1º acesso.
3. Agendamento horário: adicione ao `vercel.json` (cron horário exige plano Pro; no Hobby só diário):
   `"crons": [{ "path": "/api/coleta-cron", "schedule": "0 * * * *" }]`
   (a Vercel envia `Authorization: Bearer $CRON_SECRET` automaticamente).

## Decisões serverless
- Nenhuma escrita em disco: fotos vão ao ImgBB e só a URL é gravada no TiDB.
- Fotos são reduzidas no navegador (≤ ~2 MB) por causa do limite de ~4,5 MB por requisição na Vercel.
- Pool MySQL pequeno e reaproveitado entre invocações; datas como texto (`dateStrings`) sem conversão de fuso.
- Endpoints de análise públicos usam `Cache-Control: s-maxage` (CDN) + cache em memória de 5 min.

## Limitações dos dados (importante para o TCC)
- As métricas usam a leitura horária "atual" coletada do site de origem; máxima/mínima diária = extremos **das leituras**, não de estação meteorológica. O sistema avisa quando há < 12 leituras/dia.
- "Vento" é velocidade média informada (km/h), não rajada instrumental; "picos atípicos" são desvios estatísticos.
- Sensação térmica: temperatura aparente de Steadman (usa temperatura, vento e umidade).

## Migração do banco (automática, só adiciona)
Com `DB_AUTO_MIGRATE=false`, rode manualmente:
```sql
ALTER TABLE usuarios ADD COLUMN papel VARCHAR(20) NOT NULL DEFAULT 'usuario', ADD COLUMN ativo TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN ultimo_login DATETIME NULL;
ALTER TABLE plantas_registros ADD COLUMN status VARCHAR(12) NOT NULL DEFAULT 'pendente',
  ADD COLUMN nome_cientifico VARCHAR(160) NULL, ADD COLUMN validado_por INT NULL,
  ADD COLUMN validado_em DATETIME NULL, ADD COLUMN motivo_rejeicao VARCHAR(300) NULL;
```
(Se `plantas_registros` ainda não existir, o `CREATE TABLE` já inclui tudo.)

## Testes
`npm test` (métricas com dados sintéticos).
