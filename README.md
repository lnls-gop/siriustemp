# SiriusTemp

Aplicação web desenvolvida para o monitoramento em tempo real das temperaturas dos sistemas e subsistemas do acelerador de partículas Sirius (LNLS/CNPEM).

A aplicação utiliza PyEpics para a leitura das PVs de temperatura e apresenta os dados em gráficos interativos acessíveis pelo navegador.

## Funcionalidades

- Instalação de atalhos para Linux e Windows pela interface principal.
- Download dos instaladores diretamente pelo servidor SiriusTemp.
- Verificação de integridade por SHA-256.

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
- [Notas da versão 1.1](RELEASE_NOTES_1.1.md)
- [Notas da versão 1.0](RELEASE_NOTES_1.0.md)

## Versão

v1.1 — Inclusão da funcionalidade INSTALL APP.


## Licença

A SiriusTemp é distribuída sob a licença [GNU GPL v3.0](LICENSE).

As licenças dos componentes de terceiros incorporados à aplicação estão disponíveis em [static/vendor/](static/vendor/).

A licença GPLv3 inclui uma permissão adicional para
integração com PyEpics e EPICS Base, conforme
[LICENSE-EXCEPTION.md](LICENSE-EXCEPTION.md).


## Instalação do atalho do SiriusTemp

A partir da versão 1.1, os instaladores também podem ser baixados diretamente pela interface principal, utilizando o botão **Install App**, localizado na barra superior direita.

Os pacotes continuam na versão 1.0, pois os instaladores de atalhos não foram modificados.

O SiriusTemp disponibiliza instaladores de atalhos para Linux e Windows.

Os instaladores permitem acessar a aplicação sem a necessidade de instalar Python, Docker ou outras dependências.

### Windows

1. Acesse a [release oficial v1.0](https://github.com/lnls-gop/siriustemp/releases/tag/v1.0).
2. Baixe `SiriusTemp_Installers_v1.0.zip`.
3. Extraia todos os arquivos.
4. Execute `install_windows.bat`.
5. Abra o SiriusTemp pelo atalho criado na área de trabalho.

### Linux

1. Acesse a [release oficial v1.0](https://github.com/lnls-gop/siriustemp/releases/tag/v1.0).
2. Baixe `SiriusTemp_Installers_v1.0.tar.gz`.
3. Extraia todos os arquivos.
4. Abra um terminal no diretório extraído.
5. Execute `bash install_linux.sh`.
6. Abra o SiriusTemp pelo menu de aplicativos ou pela área de trabalho.

Dependendo do ambiente gráfico, poderá ser necessário selecionar a opção **Allow Launching (Permitir iniciar)**.

### Requisitos

- Acesso à rede interna do Sirius.
- Navegador de internet instalado.
- Em condições normais, não são necessárias permissões de administrador.

Os instaladores apenas criam atalhos de acesso à aplicação, sem modificar o servidor SiriusTemp.
