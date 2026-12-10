const boundInputs = new Set(['prompt', 'width', 'height', 'frames', 'fps', 'seed', 'outputPrefix']);

export function isWorkflowDuration(seconds) {
  return Number.isInteger(seconds) && seconds >= 5 && seconds <= 30;
}

/**
 * Captures an operator-approved graph and its explicit bindings during startup.
 * Browser clients supply only ordinary generation parameters.
 */
export function compileWorkflow({ id, version, graph, bindings }) {
  if (typeof id !== 'string' || !id || typeof version !== 'string' || !version
      || !graph || typeof graph !== 'object' || Array.isArray(graph) || !bindings) {
    throw new TypeError('Se requiere un workflow versionado aprobado y sus parámetros.');
  }

  const template = structuredClone(graph);
  const fields = Object.entries(bindings).map(([name, pair]) => {
    if (!boundInputs.has(name) || !Array.isArray(pair) || pair.length !== 2) {
      throw new TypeError('La configuración de un parámetro del workflow no es válida.');
    }
    const [node, input] = pair;
    const inputs = typeof node === 'string' && Object.hasOwn(template, node) ? template[node]?.inputs : undefined;
    if (!inputs || typeof input !== 'string' || !Object.hasOwn(inputs, input)) {
      throw new TypeError('Un parámetro apunta a una entrada ausente en el workflow.');
    }
    return [name, node, input];
  });

  if (!Object.hasOwn(bindings, 'prompt')) {
    throw new TypeError('El workflow requiere un parámetro de texto explícito.');
  }

  return {
    id,
    version,
    prepare({ prompt, width, height, fps, seconds, seed, outputPrefix }) {
      if (typeof prompt !== 'string' || prompt.length < 1 || prompt.length > 2000
          || ![width, height].every(value => Number.isInteger(value) && value >= 128 && value <= 2048)
          || fps !== 24 || !isWorkflowDuration(seconds)
          || (seed != null && (!Number.isSafeInteger(seed) || seed < 0))) {
        throw new TypeError('Los parámetros del trabajo están fuera del perfil verificado.');
      }

      if (Object.hasOwn(bindings, 'outputPrefix') && (typeof outputPrefix !== 'string'
          || !/^job-[0-9a-f-]{36}\/video$/.test(outputPrefix))) {
        throw new TypeError('El origen del archivo de salida no es válido.');
      }
      const values = { prompt, width, height, fps, frames: fps * seconds, seed, outputPrefix };
      const result = structuredClone(template);
      for (const [name, node, input] of fields) {
        if (values[name] != null) result[node].inputs[input] = values[name];
      }
      return result;
    },
  };
}
