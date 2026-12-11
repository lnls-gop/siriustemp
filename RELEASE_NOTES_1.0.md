# SiriusTemp v1.0

07/12/2026

Primeira versão oficial da SiriusTemp, baseada na versão de testes 1.10.19-test e instalada no ambiente de produção.

- Monitoramento em tempo real de 1.670 PVs de temperatura via EPICS.
- Visualização individual e Multiview, com as opções Fit Screen e Screen Cycle.
- Configuração de limites de temperatura, alarmes sonoros e relatórios de eventos e falhas de sensores.
- Ajustes no servidor web para reduzir falhas durante a recarga das páginas.

A instalação em Docker foi validada no ambiente de produção. Os arquivos de configuração e os históricos de eventos são mantidos localmente e não acompanham o pacote.

Para instalação ou atualização, consulte [DEPLOYMENT.md](DEPLOYMENT.md). Faça backup do diretório `runtime/` antes de substituir uma instalação existente.


## Instalação do atalho do SiriusTemp

Estão disponíveis instaladores para Windows e Linux que permitem criar um atalho de acesso ao SiriusTemp com o logotipo oficial do aplicativo, facilitando sua utilização.

### Windows

1. Baixe o arquivo `SiriusTemp_Installers_v1.0.zip`.
2. Extraia todos os arquivos.
3. Execute `install_windows.bat`.
4. Acesse o SiriusTemp pelo atalho criado na área de trabalho.

### Linux

1. Baixe o arquivo `SiriusTemp_Installers_v1.0.tar.gz`.
2. Extraia todos os arquivos.
3. Abra o terminal na pasta extraída.
4. Execute o comando:

   `bash install_linux.sh`

Dependendo do ambiente gráfico, poderá ser necessário selecionar a opção **Allow Launching (Permitir iniciar).**

5. Acesse o SiriusTemp pelo menu de aplicativos ou pelo atalho criado na área de trabalho.

### Requisitos

- Acesso à rede interna do Sirius.
- Navegador de internet instalado.
- Não é necessária a instalação do Python, Docker ou outras dependências da aplicação.
- Em condições normais, não são necessárias permissões de administrador.

Os instaladores apenas criam um atalho para acesso ao SiriusTemp, sem modificar o aplicativo ou seu servidor.
