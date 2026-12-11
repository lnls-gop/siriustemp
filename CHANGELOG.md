# Histórico de versões

## v1.0 - 07/12/2026

Primeira versão oficial da SiriusTemp, baseada na versão de testes 1.10.19-test e instalada no ambiente de produção.

- Monitoramento de 1.670 PVs de temperatura, distribuídas em 1.672 posições nos gráficos.
- Visualização individual, Multiview, Fit Screen e Screen Cycle.
- Configuração de limites de temperatura e alarmes sonoros por gráfico.
- Histórico de eventos e relatório de falhas de sensores em CSV e TXT.
- Ajustes de interface para monitores Full HD, WUXGA e UHD.
- Configuração do Gunicorn ajustada para reduzir falhas durante recargas da página.
- Instalação em Docker com preservação dos dados locais.

As versões anteriores à v1.0 foram utilizadas durante o desenvolvimento e os testes. O histórico detalhado está preservado nas revisões anteriores deste arquivo.



### Atualização dos instaladores — 11/12/2026

#### Adicionado

- Instaladores de atalhos para Linux e Windows.
- Suporte ao Firefox e Firefox ESR no Linux.
- Distribuição dos instaladores por meio das releases do GitHub.
- Verificação de integridade dos pacotes por SHA-256.

#### Corrigido

- Seleção automática do navegador em ambientes Linux.
- Falha na geração do script de inicialização.
- Falha de abertura da aplicação pelo atalho.

#### Alterado

- Padronização dos nomes dos instaladores em inglês.
- Atualização das instruções de instalação.
- Atualização dos pacotes ZIP e TAR.GZ.

#### Validado

- Instalação em diferentes computadores Linux.
- Instalação em ambiente Windows.

A versão da aplicação permanece v1.0.




## v1.1 - 11/12/2026

### Novas funcionalidades

- Inclusão da opção INSTALL APP na interface principal.
- Download dos instaladores Linux e Windows diretamente
  pelo servidor SiriusTemp.
- Disponibilização do checksum SHA-256 dos instaladores.
- Instruções de instalação integradas à interface.

### Melhorias de interface

- Botão de instalação integrado à barra de ferramentas.
- Ícone discreto e consistente com os demais controles.
- Identificação da funcionalidade por tooltip.
- Janela de instalação com opções para Linux e Windows.

### Validação

- Testes realizados em container Docker independente.
- Aprovação visual e funcional da interface.
- Validação dos downloads pela rede interna.
- Verificação de integridade SHA-256 dos dois pacotes.

### Compatibilidade

- Preservação dos atalhos instalados anteriormente.
- Nenhuma alteração na configuração das PVs.
- Nenhuma alteração prevista nos alarmes e históricos
  operacionais.
