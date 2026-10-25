/**
 * Endereço (frente U; S-05 `endereco cep`; CONTRATO-TELAS P3): a consulta de CEP do resgate. Até haver uma exportação
 * `@baly/core/endereco` (o `package.json` é da frente A), sai por `@baly/core/leituras` (serviço) e
 * `@baly/core/leituras/esquemas` (esquemas puros, para a tela).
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
