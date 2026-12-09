# SiriusTemp v1.0

07/12/2026

Primeira versão oficial da SiriusTemp, baseada na versão de testes 1.10.19-test e instalada no ambiente de produção.

- Monitoramento em tempo real de 1.670 PVs de temperatura via EPICS.
- Visualização individual e Multiview, com as opções Fit Screen e Screen Cycle.
- Configuração de limites de temperatura, alarmes sonoros e relatórios de eventos e falhas de sensores.
- Ajustes no servidor web para reduzir falhas durante a recarga das páginas.

A instalação em Docker foi validada no ambiente de produção. Os arquivos de configuração e os históricos de eventos são mantidos localmente e não acompanham o pacote.

Para instalação ou atualização, consulte [DEPLOYMENT.md](DEPLOYMENT.md). Faça backup do diretório `runtime/` antes de substituir uma instalação existente.
