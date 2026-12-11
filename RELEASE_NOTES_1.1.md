# SiriusTemp v1.1

11/12/2026

## Nova funcionalidade — INSTALL APP

Disponibilização dos instaladores de atalhos para Linux
e Windows diretamente na interface principal do SiriusTemp.

## Melhorias

- Botão de instalação integrado à barra de ferramentas.
- Ícone discreto e consistente com os demais controles.
- Janela de instalação com instruções para Linux e Windows.
- Download dos pacotes pela rede interna.
- Verificação de integridade dos pacotes por SHA-256.
- Independência do GitHub durante o download pela interface.

## Validação

- Interface validada em container Docker independente.
- Aprovação visual e funcional do novo botão.
- Downloads ZIP e TAR.GZ validados.
- Integridade SHA-256 dos instaladores confirmada.

## Compatibilidade

Os instaladores permanecem na versão 1.0.

Os atalhos instalados anteriormente continuam válidos,
desde que o endereço do servidor permaneça inalterado.

Não foram previstas alterações na configuração das PVs,
nos alarmes ou nos históricos operacionais.

## Instalação e atualização

Consulte DEPLOYMENT.md.

Realize backup dos dados persistentes antes de atualizar
uma instalação existente.

## Status

Validação operacional em produção pendente.
