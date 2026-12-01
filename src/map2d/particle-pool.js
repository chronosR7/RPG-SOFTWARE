export class ParticlePool {
  constructor(capacity = 640) {
    this.capacity = capacity;
    this.items = [];
    this.free = Array.from({ length: capacity }, () => ({}));
  }

  emit(values) {
    const particle = this.free.pop();
    if (!particle) return null;
    Object.assign(particle, values);
    particle.age = 0;
    this.items.push(particle);
    return particle;
  }

  update(delta) {
    for (let index = this.items.length - 1; index >= 0; index -= 1) {
      const particle = this.items[index];
      particle.age += delta;
      if (particle.age >= particle.life) {
        this.items[index] = this.items[this.items.length - 1];
        this.items.pop();
        this.free.push(particle);
        continue;
      }
      particle.vy += (particle.gravity || 0) * delta;
      particle.x += particle.vx * delta;
      particle.y += particle.vy * delta;
    }
  }
}
