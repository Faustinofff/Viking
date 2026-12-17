import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Política de Privacidad | Viking",
  description:
    "Política de privacidad de Viking. Información sobre datos personales, finalidades, derechos y contacto conforme a la Ley 25.326.",
  alternates: {
    canonical: "https://www.viking-fit.com/politica-de-privacidad",
  },
};

const LAST_UPDATED = "17 de diciembre de 2026";

const SECTIONS = [
  { id: "responsable", label: "1. Responsable del tratamiento" },
  { id: "datos", label: "2. Datos que recopilamos" },
  { id: "finalidades", label: "3. Para qué usamos los datos" },
  { id: "plataforma", label: "4. Datos durante el uso de la plataforma" },
  { id: "cookies", label: "5. Cookies y tecnologías de medición" },
  { id: "terceros", label: "6. Proveedores tecnológicos y terceros" },
  { id: "conservacion", label: "7. Conservación de los datos" },
  { id: "seguridad", label: "8. Seguridad" },
  { id: "derechos", label: "9. Tus derechos" },
  { id: "ejercicio", label: "10. Cómo ejercer tus derechos" },
  { id: "cambios", label: "11. Cambios a esta política" },
];

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight mb-4">{title}</h2>
      <div className="space-y-3 text-sm sm:text-base leading-relaxed text-white/65">{children}</div>
    </section>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3 text-sm text-amber-100/85 leading-relaxed">
      <span className="font-semibold text-amber-200">Dato pendiente de completar: </span>
      {children}
    </div>
  );
}

export default function PoliticaDePrivacidadPage() {
  return (
    <div className="min-h-screen bg-bg-primary text-white">
      <header className="border-b border-white/[0.06] bg-bg-primary/90 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/Viking.png" alt="Viking" className="w-9 h-9 object-contain" />
            <span className="text-white font-bold text-lg tracking-tight">Viking</span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center py-2 text-xs sm:text-sm text-white/60 hover:text-accent transition-colors"
          >
            Volver al inicio
          </Link>
        </div>
      </header>

      <main className="px-4 md:px-8 py-12 sm:py-16">
        <div className="max-w-5xl mx-auto">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent mb-3">
              Legal
            </p>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
              Política de Privacidad
            </h1>
            <p className="mt-4 text-base sm:text-lg text-white/65 leading-relaxed">
              En Viking nos tomamos en serio la privacidad. Esta política explica qué datos
              personales recopilamos, para qué los usamos, con quién pueden compartirse cuando es
              necesario para prestar el servicio y cómo podés ejercer tus derechos.
            </p>
            <p className="mt-4 text-xs sm:text-sm text-white/55">
              Última actualización: {LAST_UPDATED}
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-8 lg:gap-12 items-start">
            <nav
              aria-label="Índice de la política"
              className="lg:sticky lg:top-6 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5"
            >
              <p className="text-sm font-semibold text-white mb-3">Contenido</p>
              <ul className="space-y-2">
                {SECTIONS.map((s) => (
                  <li key={s.id}>
                    <a
                      href={`#${s.id}`}
                      className="block py-1 text-sm text-white/65 hover:text-accent transition-colors leading-snug"
                    >
                      {s.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <article className="space-y-10">
              <Section id="responsable" title="1. Responsable del tratamiento">
                <p>
                  El responsable del tratamiento de los datos personales recolectados a través de
                  <span className="text-white"> viking-fit.com</span> y de la plataforma Viking
                  (en adelante, “Viking”) es el titular/administrador del proyecto Viking.
                </p>
                <Note>
                  completar con la razón social o nombre y apellido del responsable, CUIT/CUIL (si
                  corresponde), domicilio legal y correo electrónico de contacto para asuntos de
                  privacidad. Mientras no exista un canal específico de privacidad, las solicitudes
                  pueden dirigirse al correo de contacto publicado en el sitio:{" "}
                  <a className="text-accent underline underline-offset-2 hover:text-accent-light" href="mailto:fitviking8@gmail.com">
                    fitviking8@gmail.com
                  </a>
                  .
                </Note>
              </Section>

              <Section id="datos" title="2. Datos que recopilamos">
                <p>Podemos recopilar los siguientes datos, según cómo uses Viking:</p>
                <ul className="list-disc pl-5 space-y-2">
                  <li>
                    <span className="text-white/85">Datos de cuenta y contacto:</span> nombre,
                    dirección de correo electrónico y foto de perfil cuando iniciás sesión con
                    Google; número de teléfono cuando lo proporcionás; y el rol que seleccionás
                    (entrenador o alumno).
                  </li>
                  <li>
                    <span className="text-white/85">Datos que completás en formularios:</span>{" "}
                    información enviada en formularios de registro, onboarding, consulta o contacto,
                    y cualquier dato que decidas incluir en mensajes o solicitudes.
                  </li>
                  <li>
                    <span className="text-white/85">Datos de uso de la plataforma:</span>{" "}
                    información necesaria para operar el servicio, como rutinas, planes, agenda,
                    registro de entrenamientos, progreso, notas, configuraciones y contenido cargado
                    por entrenadores o alumnos.
                  </li>
                  <li>
                    <span className="text-white/85">Datos técnicos:</span> información básica del
                    dispositivo/navegador, registros técnicos, cookies o identificadores similares
                    necesarios para el funcionamiento, la seguridad y la medición de la plataforma.
                  </li>
                </ul>
                <p>
                  No solicitamos datos más sensibles de los necesarios para la finalidad del
                  servicio. Si cargás información de salud, entrenamiento o nutrición dentro de la
                  plataforma, la tratamos únicamente para prestar las funcionalidades que solicitás.
                </p>
              </Section>

              <Section id="finalidades" title="3. Para qué usamos los datos">
                <p>Usamos los datos personales para:</p>
                <ul className="list-disc pl-5 space-y-2">
                  <li>Crear y administrar tu cuenta.</li>
                  <li>Responder consultas y contactar potenciales clientes.</li>
                  <li>
                    Brindar información comercial sobre planes y servicios de Viking, cuando lo
                    solicitás o cuando corresponde según la interacción que tuviste con nosotros.
                  </li>
                  <li>Gestionar registros, suscripciones, pagos y acceso a funcionalidades.</li>
                  <li>
                    Prestar los servicios de la plataforma (rutinas, nutrición, seguimiento,
                    agenda, comunicación entrenador-alumno y herramientas relacionadas).
                  </li>
                  <li>Mejorar la seguridad, prevenir abusos y mantener el correcto funcionamiento.</li>
                  <li>Medir el rendimiento del sitio y de campañas publicitarias.</li>
                  <li>Cumplir obligaciones legales o responder requerimientos de autoridades competentes.</li>
                </ul>
              </Section>

              <Section id="plataforma" title="4. Datos durante el uso de la plataforma">
                <p>
                  Cuando usás Viking como entrenador o alumno, la plataforma puede procesar datos
                  que vos mismo cargás o generás: perfil, teléfono, peso y registros de progreso,
                  rutinas, ejercicios, planes nutricionales, agenda, mensajes o notas, imágenes o
                  archivos que subas (por ejemplo, fotos de perfil, logotipos o material asociado a
                  tu cuenta) y actividad necesaria para sincronizar tu información.
                </p>
                <p>
                  Algunas funciones usan servicios de procesamiento automatizado para brindar la
                  funcionalidad solicitada. Por ejemplo, si usás funciones de asistente o escaneo
                  de comidas, el contenido que enviás (texto, audio o imagen, según la función)
                  puede ser procesado por proveedores tecnológicos para generar una respuesta o un
                  resultado. Viking no vende tus datos personales.
                </p>
              </Section>

              <Section id="cookies" title="5. Cookies y tecnologías de medición">
                <p>
                  Usamos cookies, almacenamiento local del navegador y tecnologías similares para
                  mantener tu sesión, recordar preferencias, mejorar la experiencia y medir el uso
                  del sitio.
                </p>
                <p>
                  En el sitio público de Viking está implementado el <span className="text-white/85">Meta Pixel</span>{" "}
                  (Meta Platforms), que permite medir eventos como visitas a páginas y acciones
                  relevantes (por ejemplo, registros completados) y ayudar a evaluar campañas
                  publicitarias en Meta. Estas tecnologías pueden recopilar identificadores del
                  navegador/dispositivo y datos de interacción con el sitio.
                </p>
                <p>
                  Podés configurar tu navegador para bloquear o eliminar cookies. Tené en cuenta
                  que algunas funciones de la plataforma pueden dejar de funcionar correctamente si
                  deshabilitás tecnologías necesarias para la sesión o la operación del servicio.
                </p>
              </Section>

              <Section id="terceros" title="6. Proveedores tecnológicos y terceros">
                <p>
                  Viking no comparte tus datos personales con terceros para que los usen con fines
                  propios de marketing. Sin embargo, para operar la plataforma utilizamos
                  proveedores tecnológicos que pueden procesar datos en nuestro nombre, bajo
                  instrucciones y con fines vinculados al servicio:
                </p>
                <ul className="list-disc pl-5 space-y-2">
                  <li>
                    <span className="text-white/85">Google:</span> inicio de sesión con cuenta de
                    Google (autenticación).
                  </li>
                  <li>
                    <span className="text-white/85">Supabase:</span> autenticación, base de datos
                    y almacenamiento de información/archivos de la plataforma.
                  </li>
                  <li>
                    <span className="text-white/85">Mercado Pago:</span> procesamiento de pagos y
                    suscripciones.
                  </li>
                  <li>
                    <span className="text-white/85">Groq:</span> procesamiento de solicitudes de
                    funciones de IA disponibles en la plataforma (por ejemplo, asistencia por texto,
                    transcripción de audio o análisis de imágenes cuando usás esas funciones).
                  </li>
                  <li>
                    <span className="text-white/85">Meta Platforms:</span> medición de eventos del
                    sitio mediante Meta Pixel.
                  </li>
                  <li>
                    <span className="text-white/85">Proveedor de hosting/infraestructura:</span>{" "}
                    alojamiento y entrega del sitio web y la aplicación.
                  </li>
                </ul>
                <p>
                  Estos proveedores pueden operar desde distintos países. Cuando corresponde,
                  adoptamos medidas razonables para que el tratamiento se realice con estándares
                  adecuados de protección.
                </p>
              </Section>

              <Section id="conservacion" title="7. Conservación de los datos">
                <p>
                  Conservamos los datos personales durante el tiempo necesario para cumplir las
                  finalidades descriptas en esta política: mientras mantengas una cuenta activa,
                  mientras sea necesario para prestarte el servicio, para gestionar cobros o
                  consultas, y durante los plazos adicionales que puedan exigirse por obligaciones
                  legales o para resolver reclamos.
                </p>
                <p>
                  Cuando los datos ya no sean necesarios, procuraremos eliminarlos o anonimizarlos,
                  salvo que debamos conservarlos por un motivo legal o legítimo.
                </p>
              </Section>

              <Section id="seguridad" title="8. Seguridad">
                <p>
                  Aplicamos medidas técnicas y organizativas razonables para proteger los datos
                  personales frente a accesos no autorizados, pérdida, uso indebido o divulgación.
                  Entre ellas se incluyen controles de acceso, autenticación y el uso de conexiones
                  seguras (HTTPS) cuando corresponde.
                </p>
                <p>
                  Ningún sistema de transmisión o almacenamiento es completamente seguro. Si
                  detectamos un incidente de seguridad que afecte tus datos, tomaremos las medidas
                  razonables para mitigarlo y, cuando corresponda, notificaremos a los afectados y/o
                  autoridades según la normativa aplicable.
                </p>
              </Section>

              <Section id="derechos" title="9. Tus derechos">
                <p>
                  De acuerdo con la Ley N.º 25.326 de Protección de los Datos Personales (Argentina),
                  tenés derecho a:
                </p>
                <ul className="list-disc pl-5 space-y-2">
                  <li>
                    <span className="text-white/85">Acceso:</span> solicitar información sobre los
                    datos personales que tengamos sobre vos.
                  </li>
                  <li>
                    <span className="text-white/85">Rectificación y actualización:</span> pedir la
                    corrección de datos inexactos, incompletos o desactualizados.
                  </li>
                  <li>
                    <span className="text-white/85">Supresión:</span> solicitar la eliminación de
                    datos cuando corresponda legalmente.
                  </li>
                </ul>
                <p>
                  La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA (AAIP), órgano de control de la Ley
                  N.º 25.326, tiene la atribución de atender denuncias y reclamos por incumplimientos
                  a la normativa sobre protección de datos personales.
                </p>
              </Section>

              <Section id="ejercicio" title="10. Cómo ejercer tus derechos">
                <p>
                  Para ejercer tus derechos de acceso, rectificación, actualización o supresión,
                  escribinos a{" "}
                  <a className="text-accent underline underline-offset-2 hover:text-accent-light" href="mailto:fitviking8@gmail.com">
                    fitviking8@gmail.com
                  </a>{" "}
                  con el asunto “Privacidad - Viking” e indicando tu nombre, el correo asociado a tu
                  cuenta (si tenés una) y la solicitud que querés realizar.
                </p>
                <p>
                  Podemos solicitar información adicional para verificar tu identidad antes de
                  responder. Responderemos dentro de plazos razonables y conforme a la normativa
                  aplicable.
                </p>
                <Note>
                  confirmar el canal definitivo de privacidad y, si corresponde, un domicilio para
                  notificaciones.
                </Note>
              </Section>

              <Section id="cambios" title="11. Cambios a esta política">
                <p>
                  Podemos actualizar esta Política de Privacidad para reflejar cambios en nuestros
                  servicios, en los proveedores que utilizamos o en la normativa aplicable. Cuando
                  hagamos cambios, publicaremos la versión actualizada en esta misma página e
                  indicaremos la fecha de última actualización.
                </p>
                <p>
                  Te recomendamos revisar esta política periódicamente.
                </p>
              </Section>

              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 sm:p-6">
                <p className="text-sm text-white/70 leading-relaxed">
                  <span className="font-semibold text-white">Resumen:</span> Viking usa tus datos
                  para operar la plataforma, responder consultas y mejorar el servicio. No vendemos
                  tus datos personales. Algunos proveedores tecnológicos (como autenticación, base
                  de datos, pagos, medición o IA) pueden procesar información para que Viking
                  funcione.
                </p>
              </div>
            </article>
          </div>
        </div>
      </main>

      <footer className="border-t border-white/[0.06] py-8 px-4 md:px-8">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <img src="/Viking.png" alt="Viking" className="w-6 h-6 object-contain opacity-30" />
            <span className="text-white/50 text-xs">Viking Fit © {new Date().getFullYear()}</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/politica-de-privacidad" className="inline-flex items-center py-2 text-white/60 hover:text-accent text-xs sm:text-sm transition-colors">
              Política de Privacidad
            </Link>
            <a href="mailto:fitviking8@gmail.com" className="inline-flex items-center py-2 text-white/60 hover:text-accent text-xs sm:text-sm transition-colors">
              fitviking8@gmail.com
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
