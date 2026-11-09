/**
 * O ciclo da câmera ao vivo do passo da chave (09/11): abre, lê e entrega cada código lido, até a tela desligar a
 * câmera. Sem React nem DOM, para o teste; o `LeitorCamera` liga isto ao `getUserMedia`, ao `<video>` e ao detector.
 *
 * - Página escondida (a galeria do "Ler de uma foto", outra aba, o bloqueio de tela): a câmera para e, quando a página
 *   volta, abre de novo. Antes, virava "Não foi possível usar a câmera" e não voltava.
 * - Código que a tela recusa (um QR que não é de cupom): a câmera segue lendo e ignora o mesmo código, até a pessoa
 *   apontar para o certo. Antes, parava depois da primeira leitura.
 * - Falha de verdade (permissão negada, câmera ocupada): `aoFalhar`, uma vez; a tela oferece a foto ou a chave.
 */
export interface CameraAberta {
  parar: () => void
}

export interface DependenciasDaCamera {
  /** Abre a câmera e liga o vídeo; lança se o navegador recusar. */
  abrir: () => Promise<CameraAberta>
  /** O próximo código lido; `null` quando o sinal é abortado. */
  ler: (sinal: AbortSignal) => Promise<string | null>
  aoLer: (texto: string) => void
  /** Código a pular (o que acabou de ser recusado). */
  ignorar: (texto: string) => boolean
  aoFalhar: () => void
  /** Pausa entre leituras ignoradas (injetável no teste). */
  esperar?: (ms: number) => Promise<void>
}

export interface ControleDaCamera {
  iniciar: () => void
  visibilidade: (estado: 'visible' | 'hidden') => void
  encerrar: () => void
}

const PAUSA_ENTRE_IGNORADAS_MS = 300

export function criarControleDaCamera(d: DependenciasDaCamera): ControleDaCamera {
  const esperar =
    d.esperar ??
    ((ms: number) =>
      new Promise<void>((resolver) => {
        setTimeout(resolver, ms)
      }))
  let controle: AbortController | null = null
  let camera: CameraAberta | null = null
  let encerrado = false

  function parar(): void {
    controle?.abort()
    controle = null
    camera?.parar()
    camera = null
  }

  async function rodar(sinal: AbortSignal): Promise<void> {
    // Função, e não `sinal.aborted` direto: o sinal muda durante os `await` e o TypeScript não vê isso.
    const abortado = (): boolean => sinal.aborted
    try {
      const aberta = await d.abrir()
      if (abortado()) {
        aberta.parar()
        return
      }
      camera = aberta
      while (!abortado()) {
        const texto = await d.ler(sinal)
        if (texto === null || abortado()) return
        if (d.ignorar(texto)) {
          await esperar(PAUSA_ENTRE_IGNORADAS_MS)
          continue
        }
        d.aoLer(texto)
      }
    } catch {
      if (abortado()) return
      parar()
      d.aoFalhar()
    }
  }

  function ligar(): void {
    if (encerrado || controle !== null) return
    controle = new AbortController()
    void rodar(controle.signal)
  }

  return {
    iniciar: ligar,
    visibilidade(estado) {
      if (estado === 'hidden') parar()
      else ligar()
    },
    encerrar() {
      encerrado = true
      parar()
    },
  }
}
