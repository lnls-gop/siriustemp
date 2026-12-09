# SiriusTemp

Aplicação web desenvolvida para o monitoramento em tempo real das temperaturas dos sistemas e subsistemas do acelerador de partículas Sirius (LNLS/CNPEM).

A aplicação utiliza PyEpics para a leitura das PVs de temperatura e apresenta os dados em gráficos interativos acessíveis pelo navegador.

## Funcionalidades

- Monitoramento em tempo real de 1.670 canais EPICS.
- Visualização individual ou simultânea de vários subsistemas (Multiview).
- Alternância automática entre gráficos (Screen Cycle).
- Configuração de limites de temperatura e alarmes sonoros.
- Registro e exportação de eventos em CSV e TXT.
- Relatório de falhas de sensores.
- Suporte às resoluções Full HD, WUXGA e UHD.
- Modo de simulação para testes.

## Tecnologias

- Python
- PyEpics
- Flask
- Gunicorn
- WebSocket
- JavaScript
- Apache ECharts
- Docker

## Instalação com Docker

```bash
git clone https://github.com/lnls-gop/siriustemp.git
cd siriustemp
docker compose up -d --build
```

A aplicação estará disponível na porta 8050.

Para instalação e atualização em ambiente de produção, consulte [DEPLOYMENT.md](DEPLOYMENT.md).

## Configurações

A configuração das PVs está disponível em `temperature_dashboard/pv_config.py`. As planilhas de origem são de uso interno e não acompanham a distribuição pública.

Os endereços dos servidores EPICS e do Archiver devem ser configurados localmente, utilizando o arquivo `.env.example` como referência.
As configurações dos gráficos, os arquivos de áudio e o histórico de eventos são armazenados localmente no diretório `runtime/` e não fazem parte do repositório.

## Documentação

- [Arquitetura da aplicação](ARCHITECTURE.md)
- [Instalação em produção](DEPLOYMENT.md)
- [Histórico de alterações](CHANGELOG.md)
- [Notas da versão 1.0](RELEASE_NOTES_1.0.md)

## Versão

v1.0 — primeira versão oficial.


## Licença

A SiriusTemp é distribuída sob a licença [GNU GPL v3.0](LICENSE).

As licenças dos componentes de terceiros incorporados à aplicação estão disponíveis em [static/vendor/](static/vendor/).

A licença GPLv3 inclui uma permissão adicional para
integração com PyEpics e EPICS Base, conforme
[LICENSE-EXCEPTION.md](LICENSE-EXCEPTION.md).
