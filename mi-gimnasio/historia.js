// Historia del desarrollo: preguntas que responde la familia en registro.html y que el panel muestra.
// Son las mismas que ya respondían las familias en la plataforma anterior (embarazo, desarrollo,
// colegio, salud, familia, idiomas, fortalezas). No son una prueba ni un banco de preguntas puntuado.
// Cada pregunta: id, q (texto), op (opciones) o tipo "texto"/"parrafo"; detalle = opción que abre "¿Cuál?"
// (se guarda como <id>_cual). Si cambias un id, las respuestas viejas quedan con el id anterior.

const MG_HISTORIA = (() => {
const SN = ["Sí", "No"];
const SNX = ["Sí", "No", "No sé"];
const TIEMPO = ["A tiempo", "Tarde", "No recuerdo"];

return [
  { id: "embarazo", titulo: "Embarazo y nacimiento", ayuda: "Responde lo que recuerdes. \"No sé\" también sirve.", preguntas: [
    { id: "embarazo_normal", q: "¿El embarazo fue normal?", op: SNX, detalle: "No", detalleQ: "Cuéntanos qué pasó" },
    { id: "prematuro", q: "¿Nació antes de tiempo (prematuro)?", op: SNX },
    { id: "parto_complicaciones", q: "¿Hubo complicaciones en el parto?", op: SNX, detalle: "Sí", detalleQ: "¿Cuáles?" },
    { id: "neonatal", q: "¿Tuvo problemas en sus primeros días (incubadora, ictericia u otros)?", op: SNX, detalle: "Sí", detalleQ: "¿Cuáles?" },
  ] },
  { id: "desarrollo", titulo: "Primeros años", ayuda: "Cuándo hizo cada cosa, comparado con otros niños.", preguntas: [
    { id: "gateo", q: "¿Gateó?", op: ["Sí", "No", "No recuerdo"] },
    { id: "caminar", q: "Caminar", op: TIEMPO },
    { id: "primeras_palabras", q: "Primeras palabras", op: TIEMPO },
    { id: "frases", q: "Frases de dos palabras (\"más agua\", \"mamá ven\")", op: TIEMPO },
    { id: "panal", q: "Dejar el pañal", op: [...TIEMPO, "Todavía no"] },
    { id: "notas", q: "¿Algo más de sus primeros años que quieras contarnos? (opcional)", tipo: "parrafo" },
  ] },
  { id: "colegio", titulo: "Colegio", ayuda: "Si todavía no va al colegio o jardín, márcalo en la primera pregunta.", preguntas: [
    { id: "estudia", q: "¿Va al colegio o jardín?", op: ["Sí", "Todavía no"] },
    { id: "colegio", q: "Colegio o jardín (opcional)", tipo: "texto" },
    { id: "grado", q: "Grado (opcional)", tipo: "texto" },
    { id: "desempeno", q: "¿Cómo le va?", op: ["Le va bien", "Regular", "Le cuesta", "No aplica"] },
    { id: "repitio", q: "¿Ha repetido algún grado?", op: [...SN, "No aplica"] },
    { id: "cambio", q: "¿Ha cambiado de colegio?", op: [...SN, "No aplica"] },
    { id: "apoyo", q: "¿Recibe algún apoyo especial en el colegio?", op: [...SN, "No aplica"], detalle: "Sí", detalleQ: "¿Cuál?" },
  ] },
  { id: "salud", titulo: "Salud y diagnósticos", ayuda: "Esta información es un dato sensible: solo la ven el equipo del Gimnasio y su profe.", preguntas: [
    { id: "diag_medico", q: "¿Tiene algún diagnóstico médico o neurológico?", op: SN, detalle: "Sí", detalleQ: "¿Cuál?" },
    { id: "diag_desarrollo", q: "¿Tiene algún diagnóstico psicológico o del desarrollo (por ejemplo TDAH, autismo, dislexia)?", op: [...SN, "En estudio"], detalle: "Sí", detalleQ: "¿Cuál?" },
    { id: "medicamento", q: "¿Toma algún medicamento?", op: SN, detalle: "Sí", detalleQ: "¿Cuál?" },
    { id: "vision", q: "Visión", op: ["Normal", "Usa gafas", "Tiene dificultad"] },
    { id: "audicion", q: "Audición", op: ["Normal", "Tiene dificultad"] },
  ] },
  { id: "familia", titulo: "Familia y con quién vive", ayuda: "Nos ayuda a entender su día a día.", preguntas: [
    { id: "vive_con", q: "¿Con quién vive?", tipo: "texto" },
    { id: "hermanos", q: "¿Tiene hermanos? ¿De qué edades? (opcional)", tipo: "texto" },
    { id: "ant_aprendizaje", q: "¿En la familia alguien tiene dificultades de aprendizaje?", op: SNX },
    { id: "ant_tdah", q: "¿En la familia alguien tiene TDAH?", op: SNX },
    { id: "ant_tea", q: "¿En la familia alguien tiene autismo (TEA)?", op: SNX },
  ] },
  { id: "idiomas", titulo: "Idiomas en casa", ayuda: "", preguntas: [
    { id: "idioma", q: "¿Qué idiomas se hablan en casa?", op: ["Solo español", "Español e inglés", "Otro idioma"], detalle: "Otro idioma", detalleQ: "¿Cuál?" },
    { id: "ingles", q: "¿Ha estudiado inglés antes?", op: ["Sí", "No", "Un poco"] },
  ] },
  { id: "fortalezas", titulo: "Fortalezas y lo que te preocupa", ayuda: "Con tus palabras. Esto es lo que más usa su profe para planear.", preguntas: [
    { id: "fortalezas", q: "¿En qué es bueno? ¿Qué le gusta?", tipo: "parrafo" },
    { id: "preocupaciones", q: "¿Qué te preocupa?", tipo: "parrafo" },
    { id: "expectativas", q: "¿Qué esperas del Gimnasio?", tipo: "parrafo" },
  ] },
];
})();
