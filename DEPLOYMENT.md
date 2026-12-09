# Instalação e manutenção

A SiriusTemp v1.0 utiliza Docker Compose, Python 3.10 e Gunicorn. O servidor de produção no ambiente de produção utiliza a porta 8050.

## Instalação nova

Em uma máquina autorizada, com Docker e Docker Compose instalados, obtenha o código do repositório privado. Depois de publicada a tag v1.0:

```bash
git clone https://github.com/lnls-gop/siriustemp.git
cd siriustemp

cp .env.example .env
nano .env

docker compose up -d --build
```
Antes de iniciar a aplicação, configure no arquivo `.env` os endereços dos servidores EPICS e do Archiver utilizados na instalação.

A aplicação utiliza a porta 8050 por padrão. O arquivo `.env` é de uso local e não deve ser publicado no GitHub.

Também é possível utilizar o pacote TAR.GZ da release após conferir seu SHA-256 e extrair em um diretório novo.

Confira os endereços EPICS e do Archiver no `compose.yaml` antes de iniciar. A aplicação utiliza a rede do host; não é necessário mapear portas no Compose. O acesso à porta 8050 deve ser autorizado no firewall para os computadores da rede operacional.

## Verificação

```bash
docker compose -p siriustemp-v1 ps
curl -fsS --max-time 10 http://127.0.0.1:8050/api/health
docker exec siriustemp cat /app/VERSION
```

O container deve ficar `healthy`, com `ok: true`, `backend: EPICS CA`, `simulation: false` e versão `1.0`. São esperadas 1.672 posições de PVs e 1.670 canais únicos configurados. Confira também as leituras reais, alarmes e configurações pelo navegador.

Para consultar os logs:

```bash
docker compose -p siriustemp-v1 logs --tail 50 dashboard
```

## Atualização de uma instalação existente

Prepare a nova versão em outro diretório e construa a imagem antes de parar o serviço atual. Confira as configurações locais e os volumes com `docker inspect`. Use um nome de projeto Compose diferente do anterior para preservar o container de recuperação.

Durante uma janela de manutenção, identifique o container atual e substitua `NOME_DO_CONTAINER` pelo nome correto. Execute cada comando separadamente, conferindo o resultado:

```bash
OLD=NOME_DO_CONTAINER
OLD_ID=$(docker inspect -f '{{.Id}}' "$OLD")
BACKUP="$HOME/siriustemp-backup-$(date +%Y%m%d-%H%M%S)"
mkdir -m 700 "$BACKUP"
mkdir "$BACKUP/runtime"
docker inspect "$OLD_ID" > "$BACKUP/container.json"
docker stop --timeout 45 "$OLD_ID"
docker cp "$OLD_ID":/app/runtime/. "$BACKUP/runtime/"
```

Se a cópia falhar, reinicie o container anterior e não prossiga. Preserve também quaisquer dados locais armazenados fora de `runtime/`.

Na pasta da nova versão, copie o backup e confira os arquivos:

```bash
mkdir -p runtime
cp -a "$BACKUP/runtime/." runtime/
diff -qr "$BACKUP/runtime/" runtime/
```

Se o container anterior se chamar `siriustemp`, renomeie-o antes de iniciar o novo:

```bash
if [ "$OLD" = siriustemp ]; then
    docker rename "$OLD_ID" "siriustemp-rollback-$(date +%Y%m%d-%H%M%S)"
fi
```

Confirme que a porta 8050 está livre e inicie o novo projeto com `docker compose -p NOME_DO_NOVO_PROJETO up -d --no-build dashboard`, substituindo o nome pelo utilizado no build. Repita as verificações acima com o mesmo nome de projeto. Não exclua a imagem nem o container anterior durante a validação.

## Recuperação da versão anterior

Em caso de falha, preserve os dados da nova versão e encerre apenas o novo projeto:

```bash
docker compose -p NOME_DO_NOVO_PROJETO down --timeout 45
if [ "$(docker inspect -f '{{.Name}}' "$OLD_ID")" != "/$OLD" ]; then
    docker rename "$OLD_ID" "$OLD"
fi
docker start "$OLD_ID"
curl -fsS --max-time 10 http://127.0.0.1:8050/api/health
```

Se estiver em outra sessão de terminal, recupere o nome e o ID anteriores pelo arquivo `container.json` do backup. Não misture os históricos das duas instalações automaticamente.

## Repositório

Mantenha o repositório privado e não inclua arquivos operacionais de `runtime/`, credenciais ou backups. A publicação externa depende de autorização institucional.
