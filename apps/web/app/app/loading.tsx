import estilos from '@/components/app/app.module.css'
import { Carregando } from '@/components/ui/Carregando'

/** Esqueleto enquanto a página de `/app` carrega (espaço reservado: sem salto de layout). */
export default function CarregandoArea() {
  return (
    <div className={estilos.pilha}>
      <Carregando visivel />
      <div className={estilos.esqueleto} />
    </div>
  )
}
