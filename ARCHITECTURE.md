# Arquitetura

A SiriusTemp é dividida em duas partes: um servidor Python que recebe os dados do EPICS e uma interface web que apresenta as temperaturas.

## Fluxo dos dados

```text
IOCs (EPICS) -> PyEpics -> servidor Flask -> WebSocket -> gráficos ECharts
```

O servidor mantém as PVs conectadas independentemente dos gráficos abertos no navegador. Uma PV utilizada em mais de um gráfico é monitorada uma única vez. As atualizações são agrupadas em intervalos de aproximadamente 120 ms antes do envio ao navegador.

## Organização do código

| Arquivo ou diretório | Função |
| --- | --- |
| `server.py` | Servidor web e rotas da aplicação |
| `temperature_dashboard/epics_monitor.py` | Leitura e monitoramento das PVs |
| `temperature_dashboard/pv_config.py` | Lista de sistemas, subsistemas e PVs |
| `temperature_dashboard/realtime.py` | Envio de dados via WebSocket |
| `temperature_dashboard/settings_store.py` | Configurações dos gráficos |
| `temperature_dashboard/event_log.py` | Histórico de eventos |
| `temperature_dashboard/archiver_status.py` | Consultas ao Archiver |
| `temperature_dashboard/problem_report.py` | Relatório de falhas de sensores |
| `templates/` e `static/` | Interface web e gráficos |
| `tests/` | Testes da aplicação |

## Dados locais

Os arquivos de configuração, histórico de eventos e áudios ficam em `runtime/`, fora do controle de versão. O registro de eventos continua funcionando sem navegadores conectados. Os logs são rotacionados diariamente ou ao atingir 10 MiB, com retenção padrão de 90 dias e limite total de 250 MiB para os arquivos rotacionados.

A lista de PVs utilizada pela aplicação está definida em `temperature_dashboard/pv_config.py`. As planilhas utilizadas para gerar essa configuração não fazem parte da distribuição pública.

## Servidor

Em produção, a aplicação utiliza Gunicorn com um worker e 40 threads por padrão. O worker único mantém o estado das PVs compartilhado entre as conexões web. Os parâmetros atuais de keep-alive e timeout foram adotados após os testes de estabilidade no ambiente de produção.

A configuração de rede, EPICS e volumes está em `compose.yaml`. Veja [DEPLOYMENT.md](DEPLOYMENT.md) para instalação e manutenção.
