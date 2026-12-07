// Histórico en memoria de los resultados del sondeo, con un número máximo de puntos.

class History {
  constructor(maxPoints) {
    this.maxPoints = maxPoints;
    this.points = [];
  }

  /**
   * Guarda solo los contadores de cada grupo para que el histórico ocupe poco.
   */
  add(snapshot) {
    const instances = {};
    for (const instance of snapshot.instances) {
      if (instance.error) continue;
      const groups = {};
      for (const [key, { active, inactive }] of Object.entries(instance.connections)) {
        groups[key] = [active, inactive];
      }
      instances[instance.name] = groups;
    }
    this.points.push({ t: snapshot.timestamp, instances });
    if (this.points.length > this.maxPoints) {
      this.points.splice(0, this.points.length - this.maxPoints);
    }
  }

  /**
   * Serie temporal de un grupo. Los momentos en que el grupo no tenía conexiones
   * cuentan como 0; los momentos en que la instancia falló se omiten.
   */
  series(instanceName, key) {
    const result = [];
    for (const point of this.points) {
      const groups = point.instances[instanceName];
      if (!groups) continue;
      const [active, inactive] = groups[key] || [0, 0];
      result.push({ t: point.t, active, inactive });
    }
    return result;
  }
}

module.exports = { History };
