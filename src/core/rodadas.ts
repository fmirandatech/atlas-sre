/**
 * The runs in progress, from the moment a mission leaves the queue until its run ends. The agent only opens after the
 * preparation (context, attachments, working copy), so "has an agent" is not enough to know what is running. Pure.
 */
export class Rodadas {
  private abertas = new Map<number, { parada: boolean }>();
  /** False when the mission already has a run. */
  abrir(id: number): boolean {
    if (this.abertas.has(id)) return false;
    this.abertas.set(id, { parada: false });
    return true;
  }
  encerrar(id: number): void { this.abertas.delete(id); }
  tem(id: number): boolean { return this.abertas.has(id); }
  get total(): number { return this.abertas.size; }
  /** A person asked to stop: the run ends without changing the state, which is already "cancelada". */
  pararSeAberta(id: number): void { const r = this.abertas.get(id); if (r) r.parada = true; }
  parada(id: number): boolean { return this.abertas.get(id)?.parada === true; }
}
