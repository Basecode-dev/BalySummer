import { classesDo } from './classesDoColega.ts'
import acesso from './acesso.module.css'
import paginas from './paginas.module.css'

/** Site público (hero.css + paginas.css do colega). */
export const cx = classesDo(paginas)

/** Telas de conta (app.css do colega: tela dividida). */
export const ax = classesDo(acesso)

export { acesso, paginas }
