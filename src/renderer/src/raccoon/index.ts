// STUB, owned by the raccoon agent.
import { Raccoon, RaccoonHost } from '../contracts'

export function createRaccoon(_host: RaccoonHost): Raccoon {
  return { tick: () => false, draw: () => undefined, react: () => undefined, hit: () => false, click: () => undefined, night: false }
}
