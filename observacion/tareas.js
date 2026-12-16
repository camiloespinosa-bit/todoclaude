// Tareas de DC (funciones ejecutivas) de la Fase Crítica (11 a 15 años) — El Gimnasio del Cerebro.
// Traídas de la plataforma anterior (Lovable), rama corregida claude/friendly-hypatia-9rb4en de
// centrocognitivo, con las mismas reglas del tamizaje: src/components/critical-evaluation/tasks/
// TaskDigitalSpy, TaskActiveRadar, TaskStroopMission, TaskMentalChameleon y TaskSpeedCode.
//
// Cada tarea pinta su pantalla dentro de un contenedor y devuelve (con una promesa) los datos
// crudos, con los mismos nombres de campo de la plataforma anterior. El índice de 0 a 100 lo
// calcula el servidor (supabase/migrations/026_observaciones_dc.sql): aquí no se califica nada
// y el estudiante no ve puntajes.
//
// Todo se pinta como texto (textContent), nunca como HTML.

(() => {
  const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const ahora = () => performance.now();
  const azar = (n) => Math.floor(Math.random() * n);

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  function boton(clase, texto, alTocar) {
    const b = crear("button", clase, texto);
    b.type = "button";
    b.addEventListener("click", alTocar);
    return b;
  }

  // Muestra un botón y espera a que lo toquen.
  function esperarBoton(contenedor, titulo, texto, etiqueta) {
    return new Promise((ok) => {
      const caja = crear("div", "obs-pausa");
      caja.append(crear("h2", "", titulo));
      if (texto) caja.append(crear("p", "", texto));
      caja.append(boton("boton boton--primario", etiqueta, () => ok()));
      contenedor.replaceChildren(caja);
      caja.querySelector("button").focus();
    });
  }

  // ======================================================================
  // 1. Secuencias Complejas (memoria de trabajo). 4 niveles de 3 ensayos; se sube de nivel con 2 de 3.
  //    Nivel 1 = 4 elementos ... nivel 4 = 7. 20 segundos para responder cada ensayo.
  // ======================================================================
  const LETRAS_WM = ["A", "C", "F", "G", "H", "J", "K", "L", "P", "R", "T", "W"];
  const NUMEROS_WM = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

  function secuenciaAlAzar(largo) {
    const todos = [...LETRAS_WM, ...NUMEROS_WM];
    const s = [];
    while (s.length < largo) {
      const c = todos[azar(todos.length)];
      if (c !== s[s.length - 1]) s.push(c);
    }
    return s;
  }

  async function secuencias(contenedor) {
    const ENSAYOS = 3, PARA_PASAR = 2, MAX_NIVEL = 4, LIMITE_MS = 20000;
    const inicio = Date.now();
    const ensayos = [];
    const pantalla = crear("div", "obs-tarea obs-wm");
    const estado = crear("p", "obs-estado");
    const visor = crear("div", "obs-visor");
    const casillas = crear("div", "obs-casillas");
    const teclado = crear("div", "obs-teclado");
    pantalla.append(estado, visor, casillas, teclado);
    contenedor.replaceChildren(pantalla);

    function responder(secuencia) {
      return new Promise((ok) => {
        const respuesta = [];
        const t0 = ahora();
        let terminado = false;
        const pintar = () => {
          casillas.replaceChildren(...secuencia.map((_, i) =>
            crear("span", i < respuesta.length ? "obs-casilla obs-casilla--llena" : "obs-casilla", respuesta[i] ?? "")));
        };
        const fin = () => {
          if (terminado) return;
          terminado = true;
          clearTimeout(reloj);
          teclado.replaceChildren();
          casillas.replaceChildren();
          ok({ respuesta: [...respuesta], rt: Math.round(ahora() - t0) });
        };
        const reloj = setTimeout(fin, LIMITE_MS);
        const fila1 = crear("div", "obs-teclado__fila obs-teclado__fila--letras");
        const fila2 = crear("div", "obs-teclado__fila obs-teclado__fila--numeros");
        for (const c of LETRAS_WM) fila1.append(boton("obs-tecla", c, () => { respuesta.push(c); pintar(); if (respuesta.length >= secuencia.length) fin(); }));
        for (const c of NUMEROS_WM) fila2.append(boton("obs-tecla", c, () => { respuesta.push(c); pintar(); if (respuesta.length >= secuencia.length) fin(); }));
        const borrar = boton("obs-tecla obs-tecla--borrar", "← Borrar", () => { respuesta.pop(); pintar(); });
        teclado.replaceChildren(fila1, fila2, borrar);
        visor.replaceChildren(crear("span", "obs-visor__ayuda", "Escribe la secuencia en orden"));
        pintar();
      });
    }

    let nivel = 1;
    while (true) {
      let aciertos = 0;
      for (let ensayo = 1; ensayo <= ENSAYOS; ensayo++) {
        const secuencia = secuenciaAlAzar(nivel + 3);
        estado.textContent = `Nivel ${nivel} de ${MAX_NIVEL} · Ensayo ${ensayo} de ${ENSAYOS}`;
        for (const c of secuencia) {
          visor.replaceChildren(crear("span", "obs-visor__grande", c));
          await esperar(1000);
          visor.replaceChildren();
          await esperar(500);
        }
        const { respuesta, rt } = await responder(secuencia);
        const correcto = respuesta.length === secuencia.length && respuesta.every((c, i) => c === secuencia[i]);
        if (correcto) aciertos++;
        ensayos.push({ level: nivel, trial: ensayo, sequence: secuencia, response: respuesta, correct: correcto, rt_ms: rt });
        visor.replaceChildren(crear("span", correcto ? "obs-bien" : "obs-mal", correcto ? "¡Correcto!" : `Era: ${secuencia.join(" ")}`));
        await esperar(1200);
      }
      if (aciertos >= PARA_PASAR && nivel < MAX_NIVEL) nivel++;
      else break;
    }

    const correctos = ensayos.filter((e) => e.correct);
    const errores = {};
    for (const e of ensayos.filter((x) => !x.correct)) {
      e.response.forEach((c, i) => {
        if (i < e.sequence.length && c !== e.sequence[i]) {
          const tipo = i === 0 ? "first_pos" : i === e.sequence.length - 1 ? "last_pos" : "mid_pos";
          errores[tipo] = (errores[tipo] ?? 0) + 1;
        }
      });
      if (e.response.length < e.sequence.length) errores.incomplete = (errores.incomplete ?? 0) + 1;
      if (e.response.length === 0) errores.timeout = (errores.timeout ?? 0) + 1;
    }
    return {
      max_level: Math.max(...ensayos.map((e) => e.level)),
      total_correct: correctos.length,
      total_trials: ensayos.length,
      avg_rt: correctos.length ? Math.round(correctos.reduce((s, e) => s + e.rt_ms, 0) / correctos.length) : 0,
      error_patterns: errores,
      trials: ensayos,
      duration_ms: Date.now() - inicio,
    };
  }

  // ======================================================================
  // 2. Freno de Emergencia (control inhibitorio). 2 niveles de 60 segundos.
  //    Nivel 1: tocar cuando sale la X. Nivel 2: tocar solo cuando la X sale justo después de una A.
  //    Cada letra se ve 200 ms; sale una nueva cada 800 ms.
  // ======================================================================
  const ABECEDARIO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

  function estadisticasRadar(nivel, ensayos) {
    let hits = 0, misses = 0, fa = 0, cr = 0;
    const rts = [];
    for (const e of ensayos) {
      if (e.isTarget) { if (e.responded) { hits++; if (e.rt_ms) rts.push(e.rt_ms); } else misses++; }
      else if (e.responded) fa++; else cr++;
    }
    const acotar = (p) => Math.min(Math.max(p, 0.01), 0.99);
    const zInv = (p) => {
      const a = 0.147, ln = Math.log(1 - p * p), s = Math.sign(p);
      return s * Math.sqrt(Math.sqrt((2 / (Math.PI * a) + ln / 2) ** 2 - ln / a) - (2 / (Math.PI * a) + ln / 2));
    };
    const hr = acotar(hits / Math.max(hits + misses, 1));
    const far = acotar(fa / Math.max(fa + cr, 1));
    const media = rts.length ? Math.round(rts.reduce((s, r) => s + r, 0) / rts.length) : 0;
    const variab = rts.length > 1 ? Math.round(Math.sqrt(rts.reduce((s, r) => s + (r - media) ** 2, 0) / (rts.length - 1))) : 0;
    return {
      level: nivel, hits, misses, false_alarms: fa, correct_rejections: cr,
      d_prime: Math.round((zInv(hr) - zInv(far)) * 100) / 100, mean_rt: media, rt_variability: variab, trials: ensayos,
    };
  }

  async function freno(contenedor) {
    const NIVELES = [
      { reglas: "Toca la pantalla cada vez que veas la letra X.", esObjetivo: (l) => l === "X" },
      { reglas: "Ahora toca SOLO cuando la X salga justo después de una A. Si la X sale después de otra letra, no toques.", esObjetivo: (l, previa) => l === "X" && previa === "A" },
    ];
    const DURACION_MS = 60000, ESTIMULO_MS = 200, ENTRE_MS = 800, TASA_X = 0.3;
    const inicio = Date.now();
    const niveles = [];

    for (let i = 0; i < NIVELES.length; i++) {
      const cfg = NIVELES[i];
      await esperarBoton(contenedor, `Nivel ${i + 1} de ${NIVELES.length}`, cfg.reglas, "Empezar");
      const pantalla = crear("div", "obs-tarea obs-radar");
      const visor = crear("div", "obs-visor obs-visor--toque");
      const ayuda = crear("p", "obs-estado", cfg.reglas);
      pantalla.append(visor, ayuda);
      contenedor.replaceChildren(pantalla);
      visor.textContent = "+";

      let actual = null;
      const tocar = (ev) => {
        if (ev.type === "keydown" && ev.code !== "Space") return;
        if (ev.type === "keydown") ev.preventDefault();
        if (!actual || actual.responded) return;
        actual.responded = true;
        actual.rt_ms = Math.round(ahora() - actual.t0);
        visor.classList.add("obs-visor--tocado");
      };
      pantalla.addEventListener("pointerdown", tocar);
      document.addEventListener("keydown", tocar);

      const ensayos = [];
      let previa = null;
      const t0nivel = Date.now();
      await esperar(1000);
      while (Date.now() - t0nivel < DURACION_MS) {
        let letra = "X";
        if (Math.random() >= TASA_X) do { letra = ABECEDARIO[azar(26)]; } while (letra === "X");
        actual = { stimulus: letra, prevStimulus: previa, isTarget: cfg.esObjetivo(letra, previa), responded: false, rt_ms: null, correct: false, timestamp: Date.now(), t0: ahora() };
        visor.classList.remove("obs-visor--tocado");
        visor.textContent = letra;
        await esperar(ESTIMULO_MS);
        visor.textContent = "+";
        await esperar(ENTRE_MS - ESTIMULO_MS);
        const { t0, ...ensayo } = actual;
        ensayo.correct = ensayo.isTarget ? ensayo.responded : !ensayo.responded;
        ensayos.push(ensayo);
        previa = letra;
      }
      actual = null;
      pantalla.removeEventListener("pointerdown", tocar);
      document.removeEventListener("keydown", tocar);
      niveles.push(estadisticasRadar(i + 1, ensayos));
    }
    return { levels: niveles, duration_ms: Date.now() - inicio };
  }

  // ======================================================================
  // 3. Cambio de Reglas (Stroop, flexibilidad). Práctica con 4 rectángulos, fase 1 (16 palabras en
  //    blanco: tocar el color que DICE) y fase 2 (16 palabras de colores: tocar el color de la TINTA;
  //    60% no coinciden). Cruz de 300 ms entre palabras.
  // ======================================================================
  const COLORES = [
    { clave: "red", nombre: "ROJO", hex: "#E53935" },
    { clave: "blue", nombre: "AZUL", hex: "#1E88E5" },
    { clave: "green", nombre: "VERDE", hex: "#43A047" },
    { clave: "yellow", nombre: "AMARILLO", hex: "#FDD835" },
  ];

  async function stroop(contenedor) {
    const N = 16, CRUZ_MS = 300;
    const inicio = Date.now();
    const fases = [];

    const estimulos = {
      practice: () => [...COLORES].sort(() => Math.random() - 0.5).map((c) => ({ type: "rect", inkColor: c.hex, correctKey: c.clave })),
      phase1: () => Array.from({ length: N }, () => {
        const c = COLORES[azar(4)];
        return { type: "word", word: c.nombre, inkColor: "#FFFFFF", correctKey: c.clave };
      }),
      phase2: () => Array.from({ length: N }, () => {
        const p = azar(4);
        let t = p;
        if (Math.random() < 0.6) do { t = azar(4); } while (t === p);
        return { type: "word", word: COLORES[p].nombre, inkColor: COLORES[t].hex, correctKey: COLORES[t].clave };
      }),
    };
    const TEXTOS = {
      practice: ["Práctica: colores", "Toca el botón del mismo color del rectángulo."],
      phase1: ["Fase 1: leer", "Verás nombres de colores en letra blanca. Toca el color que DICE la palabra."],
      phase2: ["Fase 2: ¡atención!", "Ahora las palabras tienen color. Toca el color de la TINTA, no lo que dice la palabra. Ejemplo: si dice ROJO en letras azules, toca AZUL."],
    };

    for (const fase of ["practice", "phase1", "phase2"]) {
      await esperarBoton(contenedor, TEXTOS[fase][0], TEXTOS[fase][1], fase === "practice" ? "Practicar" : "Empezar");
      const lista = estimulos[fase]();
      const pantalla = crear("div", "obs-tarea obs-stroop");
      const estado = crear("p", "obs-estado");
      const visor = crear("div", "obs-visor");
      const botones = crear("div", "obs-colores");
      pantalla.append(estado, visor, botones);
      contenedor.replaceChildren(pantalla);

      const ensayos = [];
      for (let i = 0; i < lista.length; i++) {
        const est = lista[i];
        estado.textContent = fase === "practice" ? "Práctica" : `${TEXTOS[fase][0]} · ${i + 1} de ${lista.length}`;
        visor.replaceChildren();
        if (est.type === "rect") {
          const r = crear("span", "obs-rect");
          r.style.background = est.inkColor;
          visor.append(r);
        } else {
          const w = crear("span", "obs-visor__palabra", est.word);
          w.style.color = est.inkColor;
          visor.append(w);
        }
        const t0 = ahora();
        const respuesta = await new Promise((ok) => {
          botones.replaceChildren(...COLORES.map((c) => {
            const b = boton("obs-color", c.nombre, () => {
              if (ahora() - t0 < 100) return;   // toque anticipado: no cuenta
              ok(c.clave);
            });
            b.style.setProperty("--color", c.hex);
            return b;
          }));
        });
        botones.replaceChildren();
        ensayos.push({ phase: fase, trialNum: i + 1, stimulus: est, response: respuesta, correct: respuesta === est.correctKey, rt_ms: Math.round(ahora() - t0) });
        if (i + 1 < lista.length) {
          visor.replaceChildren(crear("span", "obs-visor__cruz", "+"));
          await esperar(CRUZ_MS);
        }
      }
      if (fase !== "practice") {
        const bien = ensayos.filter((e) => e.correct);
        fases.push({
          phase: fase, trials: ensayos,
          accuracy: Math.round((bien.length / ensayos.length) * 100),
          meanRt: bien.length ? Math.round(bien.reduce((s, e) => s + e.rt_ms, 0) / bien.length) : 0,
        });
      }
    }
    const p1 = fases.find((f) => f.phase === "phase1");
    const p2 = fases.find((f) => f.phase === "phase2");
    return { phases: fases, stroop_effect: (p2?.meanRt ?? 0) - (p1?.meanRt ?? 0), duration_ms: Date.now() - inicio };
  }

  // ======================================================================
  // 4. Camaleón Mental (cartas, flexibilidad). La regla oculta empieza en color y cambia (forma,
  //    cantidad) tras 3 aciertos seguidos, sin aviso. Termina con 3 cambios, 24 cartas o 4 errores
  //    seguidos.
  // ======================================================================
  const FORMAS = ["star", "triangle", "square", "circle"];
  const COLORES_CARTA = ["#E53935", "#43A047", "#1E88E5", "#FDD835"];
  const REFERENCIAS = [
    { shape: "star", color: "#E53935", quantity: 1 },
    { shape: "triangle", color: "#43A047", quantity: 2 },
    { shape: "square", color: "#1E88E5", quantity: 3 },
    { shape: "circle", color: "#FDD835", quantity: 4 },
  ];
  const REGLAS = ["color", "shape", "quantity"];
  const SVG = "http://www.w3.org/2000/svg";

  function figura(forma, color) {
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("class", "obs-figura");
    let el;
    if (forma === "star") { el = document.createElementNS(SVG, "polygon"); el.setAttribute("points", "12,2 15,9 22,9 16.5,14 18.5,21 12,17 5.5,21 7.5,14 2,9 9,9"); }
    else if (forma === "triangle") { el = document.createElementNS(SVG, "polygon"); el.setAttribute("points", "12,3 22,21 2,21"); }
    else if (forma === "square") { el = document.createElementNS(SVG, "rect"); el.setAttribute("x", "3"); el.setAttribute("y", "3"); el.setAttribute("width", "18"); el.setAttribute("height", "18"); el.setAttribute("rx", "2"); }
    else { el = document.createElementNS(SVG, "circle"); el.setAttribute("cx", "12"); el.setAttribute("cy", "12"); el.setAttribute("r", "10"); }
    el.setAttribute("fill", color);
    s.append(el);
    return s;
  }

  const NOMBRE_FORMA = { star: "estrella", triangle: "triángulo", square: "cuadrado", circle: "círculo" };
  const NOMBRE_COLOR = { "#E53935": "roja", "#43A047": "verde", "#1E88E5": "azul", "#FDD835": "amarilla" };

  function carta(c, clase) {
    const el = crear("span", clase);
    el.setAttribute("aria-label", `${c.quantity} ${NOMBRE_FORMA[c.shape]} ${NOMBRE_COLOR[c.color]}`);
    for (let i = 0; i < c.quantity; i++) el.append(figura(c.shape, c.color));
    return el;
  }

  const coincide = (c, ref, regla) => c[regla] === ref[regla];

  async function camaleon(contenedor) {
    const PARA_CAMBIAR = 3, MAX_CATEGORIAS = 3, MAX_CARTAS = 24, MAX_ERRORES = 4;
    const inicio = Date.now();
    const ensayos = [];
    let regla = 0, previa = null, seguidos = 0, errores = 0, categorias = 0;

    const pantalla = crear("div", "obs-tarea obs-cartas");
    const estado = crear("p", "obs-estado");
    const refs = crear("div", "obs-referencias");
    const visor = crear("div", "obs-visor");
    const ayuda = crear("p", "obs-ayuda", "Toca la carta de arriba que va con la carta de abajo. Descubre la regla con las pistas ✓ y ✕.");
    pantalla.append(estado, refs, visor, ayuda);
    contenedor.replaceChildren(pantalla);

    while (categorias < MAX_CATEGORIAS && ensayos.length < MAX_CARTAS && errores < MAX_ERRORES) {
      const c = { shape: FORMAS[azar(4)], color: COLORES_CARTA[azar(4)], quantity: 1 + azar(4) };
      estado.textContent = `Carta ${ensayos.length + 1}`;
      visor.replaceChildren(carta(c, "obs-carta obs-carta--grande"));
      const t0 = ahora();
      const elegida = await new Promise((ok) => {
        refs.replaceChildren(...REFERENCIAS.map((r, i) => {
          const b = boton("obs-carta obs-carta--ref", "", () => ok(i));
          b.append(carta(r, "obs-carta__figuras"));
          b.setAttribute("aria-label", b.firstChild.getAttribute("aria-label"));
          return b;
        }));
      });
      refs.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      const nombreRegla = REGLAS[regla];
      const correcto = coincide(c, REFERENCIAS[elegida], nombreRegla);
      ensayos.push({
        trialNum: ensayos.length + 1, card: c, rule: nombreRegla, prevRule: previa, chosen: elegida, correct: correcto,
        perseverative: !correcto && previa !== null && coincide(c, REFERENCIAS[elegida], previa), rt_ms: Math.round(ahora() - t0),
      });
      visor.replaceChildren(crear("span", correcto ? "obs-bien obs-bien--grande" : "obs-mal obs-mal--grande", correcto ? "✓" : "✕"));
      await esperar(800);
      if (correcto) {
        errores = 0;
        seguidos++;
        if (seguidos >= PARA_CAMBIAR) { previa = nombreRegla; regla = (regla + 1) % 3; categorias++; seguidos = 0; }
      } else {
        seguidos = 0;
        errores++;
      }
    }

    const bien = ensayos.filter((e) => e.correct);
    const mal = ensayos.filter((e) => !e.correct);
    const pers = ensayos.filter((e) => e.perseverative).length;
    return {
      categories_completed: categorias,
      total_correct: bien.length,
      total_errors: mal.length,
      perseverative_errors: pers,
      perseverative_pct: mal.length ? Math.round((pers / mal.length) * 100) : 0,
      total_trials: ensayos.length,
      avg_rt: bien.length ? Math.round(bien.reduce((s, e) => s + e.rt_ms, 0) / bien.length) : 0,
      trials: ensayos,
      duration_ms: Date.now() - inicio,
    };
  }

  // ======================================================================
  // 5. Código Veloz (atención sostenida y velocidad). 8 símbolos con su número en la clave; 54
  //    segundos para tocar el número de cada símbolo que aparece.
  // ======================================================================
  const SIMBOLOS = ["★", "▲", "●", "■", "♦", "♥", "♫", "☂", "♠"];

  async function codigo(contenedor) {
    const PARES = 8, TIEMPO_MS = 54000;
    const activos = SIMBOLOS.slice(0, PARES);
    const orden = Array.from({ length: 60 }, () => azar(PARES));
    const ensayos = [];

    const pantalla = crear("div", "obs-tarea obs-codigo");
    const estado = crear("p", "obs-estado");
    const clave = crear("div", "obs-clave");
    for (let i = 0; i < PARES; i++) {
      const par = crear("span", "obs-clave__par");
      par.append(crear("span", "obs-clave__simbolo", activos[i]), crear("span", "obs-clave__numero", String(i + 1)));
      clave.append(par);
    }
    const visor = crear("div", "obs-visor");
    const teclado = crear("div", "obs-numeros");
    pantalla.append(estado, clave, visor, teclado);
    contenedor.replaceChildren(pantalla);

    const inicio = Date.now();
    let i = 0;
    let t0 = ahora();
    const mostrar = () => {
      visor.replaceChildren(crear("span", "obs-visor__grande", activos[orden[i % orden.length]]));
      t0 = ahora();
    };
    await new Promise((ok) => {
      for (let n = 1; n <= PARES; n++) {
        teclado.append(boton("obs-tecla obs-tecla--numero", String(n), () => {
          const idx = orden[i % orden.length];
          const correcto = n === idx + 1;
          ensayos.push({ level: 1, trialNum: i + 1, symbol: activos[idx], correctNum: idx + 1, response: n, correct: correcto, rt_ms: Math.round(ahora() - t0) });
          if (!correcto) { visor.classList.add("obs-visor--error"); setTimeout(() => visor.classList.remove("obs-visor--error"), 300); }
          i++;
          mostrar();
        }));
      }
      mostrar();
      const reloj = setInterval(() => {
        const queda = TIEMPO_MS - (Date.now() - inicio);
        estado.textContent = `Quedan ${Math.max(0, Math.ceil(queda / 1000))} s`;
        if (queda <= 0) { clearInterval(reloj); teclado.replaceChildren(); ok(); }
      }, 200);
    });

    const bien = ensayos.filter((e) => e.correct);
    const duracion = Date.now() - inicio;
    return {
      total_correct: bien.length,
      total_trials: ensayos.length,
      accuracy: ensayos.length ? Math.round((bien.length / ensayos.length) * 100) : 0,
      correct_per_minute: Math.round((bien.length / (duracion / 1000)) * 60),
      avg_rt: bien.length ? Math.round(bien.reduce((s, e) => s + e.rt_ms, 0) / bien.length) : 0,
      max_level: 1,
      key_peeks: 0,
      trials: ensayos,
      duration_ms: duracion,
    };
  }

  // ---------- Catálogo ----------
  window.TAREAS_DC = {
    "critica.dc_working_memory": {
      instrucciones: [
        "Verás letras y números, uno por uno.",
        "Cuando desaparezcan, escríbelos en el mismo orden con el teclado de la pantalla.",
        "Si te equivocas antes de terminar, borra con ←.",
        "Las secuencias se van haciendo más largas.",
      ],
      ejemplo: "Si ves A → 3 → K → 7, escribes A, 3, K, 7.",
      correr: secuencias,
    },
    "critica.dc_inhibitory_control": {
      instrucciones: [
        "Mira siempre el centro: las letras salen muy rápido.",
        "Toca la pantalla solo cuando veas la letra que te digan.",
        "Con las otras letras, frena: no toques.",
        "Son dos niveles de un minuto. Antes de cada uno te explicamos la regla.",
      ],
      ejemplo: "En el nivel 1, si sale X tocas; si sale M, no tocas.",
      correr: freno,
    },
    "critica.dc_cognitive_flexibility": {
      instrucciones: [
        "Primero practicas con rectángulos de colores.",
        "En la fase 1 tocas el color que dice la palabra.",
        "En la fase 2 tocas el color de la tinta, aunque la palabra diga otro.",
        "Responde rápido, pero sin adivinar.",
      ],
      ejemplo: "Si ves la palabra ROJO escrita en azul, en la fase 2 tocas AZUL.",
      correr: stroop,
    },
    "critica.dc_planning": {
      instrucciones: [
        "Arriba hay 4 cartas. Abajo sale una carta nueva.",
        "Toca la carta de arriba que crees que va con ella: puede ser por color, por forma o por cantidad.",
        "No te decimos la regla: descúbrela con las pistas ✓ y ✕.",
        "La regla cambia sin aviso. Cuando empieces a fallar, busca la nueva.",
      ],
      ejemplo: "Si la regla es el color, una carta con 2 estrellas azules va con la de 3 cuadrados azules.",
      correr: camaleon,
    },
    "critica.dc_sustained_attention": {
      instrucciones: [
        "Arriba está la clave: cada símbolo tiene un número.",
        "Sale un símbolo en el centro: toca su número lo más rápido que puedas.",
        "Tienes 54 segundos. Rápido, pero con cuidado.",
      ],
      ejemplo: "Si en la clave ★ es 1 y sale ★, tocas 1.",
      correr: codigo,
    },
  };
})();
