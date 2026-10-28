/**
 * Endereço (frente U; S-05 `endereco cep`; CONTRATO-TELAS P3): a consulta de CEP do resgate, por `@baly/core/endereco`
 * (serviço, só no servidor) e `@baly/core/endereco/esquemas` (esquemas puros, que a tela pode importar no cliente).
 * As reexportações em `@baly/core/leituras` e `@baly/core/leituras/esquemas` continuam, para quem já as usa.
 */
export {
  criarConsultarCep,
  ERROS_DO_CEP,
  LIMITE_DO_CORPO_CEP,
  ORIGEM_VIACEP,
  TEMPO_LIMITE_CEP_MS,
  urlDoViaCep,
  VALIDADE_DO_CACHE_CEP_MS,
} from './cep.ts'
export type { CodigoDoCep, ExtrasDoCep } from './cep.ts'
export * from './esquemas.ts'
