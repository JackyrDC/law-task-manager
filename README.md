# Law Task Manager

<details name="readme-language" open>
<summary>English</summary>

## Overview

Law Task Manager is a web app for law firms to organize cases, documents, and tasks. It extracts text from documents and uses Azure AI Foundry to suggest tasks linked to a case. A lawyer reviews each suggestion before accepting it.

## Features

- Sign-in and lawyer/firm information through Supabase.
- Browse cases, their documents, and their tasks.
- Upload PDF and DOCX documents to Supabase Storage.
- Suggest tasks with a source excerpt from the document.
- Create tasks manually, edit them, change their status, or delete them.

## AI document review

```mermaid
flowchart TD
    A[Select a case and document] --> B[Extract text in the browser]
    B --> C[POST original file to /api/files/upload]
    C --> D[Authenticate and enforce 3 documents/hour per user and IP]
    D --> E[Upload to Supabase Storage and save metadata]
    E --> F{At least 200 extracted characters?}
    F -->|No| G[Set sin_texto and skip AI analysis]
    F -->|Yes| H[Send fileId and text to /api/files/analyze]
    H --> I[Check session and file record]
    I --> J[Request task suggestions from Azure AI Foundry]
    J --> K[Validate JSON, fields, and source excerpts]
    K -->|Invalid| L[Retry once]
    L --> M[Validate the retry]
    M -->|Invalid| X[Return an error to the form]
    K -->|Valid| N{Any suggestions?}
    M -->|Valid| N
    N -->|No| O[Show zero proposed tasks]
    N -->|Yes| P[Save tasks with proposed status]
    P --> Q[Lawyer reviews and decides]
```

1. Text extraction runs in the browser: PDF.js handles PDFs and Mammoth handles DOCX.
2. The original file is sent to `/api/files/upload`, which authenticates the lawyer and enforces a rolling limit of three documents per hour for both the lawyer and client IP. Supabase enforces this across app instances using an atomic database function; the IP is stored only as a SHA-256 hash. Apply `supabase/migrations/20261214215300_document_upload_rate_limit.sql` to Supabase before deploying. The hosting proxy must provide a trustworthy client IP in `x-nf-client-connection-ip` or `x-real-ip`. A restrictive Storage policy blocks direct client uploads, and the API writes to Storage with the server-only service role key after checking the limit.
3. If the extracted text is shorter than 200 characters, the file is kept, its status is set to `sin_texto`, and Azure is not called. Scanned documents without a text layer are not OCR-processed.
4. The analysis endpoint checks the authenticated session and the file record. It sends Foundry at most the first 15,000 characters of extracted text.
5. The model is asked for a JSON array of tasks, or an empty array if it finds no actionable items. Document contents are passed as untrusted data; system instructions explicitly tell the model to ignore instructions embedded in the document. Each task includes a title, description, optional due date, priority (`alta`, `media`, or `baja`), source excerpt, and confidence. Dates must be explicit in the document, and each excerpt must match the text verbatim.
6. The response is validated before it is saved. Invalid JSON or fields trigger one retry; a second invalid response is reported as an error rather than as an empty review.
7. Valid suggestions are saved with status `propuesta` and appear under **Needs review**. A lawyer can accept, discard, complete, edit, or delete them. The AI never accepts a task automatically.

The file picker also lists `.doc`, but the current Word extractor uses Mammoth, which supports DOCX; legacy binary DOC files are not currently supported.

## Data flow to Azure

```mermaid
flowchart LR
    F[File in browser] -->|Original binary| U[Next.js server: /api/files/upload]
    U -->|Rate-limited upload| S[Supabase Storage: cases_files]
    F -->|Extracted text| R[Next.js server: /api/files/analyze]
    R -->|Limited text and prompt| A[Azure AI Foundry: Responses API]
    K[AZURE_FOUNDRY_API_KEY] -. api-key header, server only .-> A
    A -->|JSON response| R
    R -->|Validated tasks| D[Supabase: tasks table]
```

- **The file binary is not sent to Azure.** The browser extracts text; the original file is stored in Supabase Storage.
- Document uploads go through the authenticated API and are limited to three per hour per lawyer and IP.
- The Azure request is made on the server. Foundry receives the prompt and extracted text, but not the file, `fileId`, or Supabase credentials.
- The app uses the Responses API with model `gpt-5`. It stores only validated task fields and their source excerpts in `tasks`; it does not persist the complete Azure response.
- `AZURE_FOUNDRY_API_KEY` must stay server-side. Never expose it with a `NEXT_PUBLIC_` prefix or in browser code.

## Technology

- Next.js 16 App Router, React, and TypeScript.
- Supabase Auth, PostgreSQL, and Storage.
- Azure AI Foundry Responses API.
- PDF.js and Mammoth for PDF and DOCX text extraction.
- Tailwind CSS and Zod.

## Local setup

Requirements: Node.js 22.13 or later (or 24 or later) and pnpm 10.26.2.

1. Install dependencies:

   ```bash
   corepack pnpm install
   ```

2. Create `.env.local` in the project root:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<supabase-publishable-key>
   SUPABASE_SERVICE_ROLE_KEY=<server-only-service-role-key>
   AZURE_API=https://<resource>.services.ai.azure.com/openai/v1/responses
   AZURE_FOUNDRY_API_KEY=<azure-foundry-api-key>
   ```

   `SUPABASE_SERVICE_ROLE_KEY` is used only by the upload API to write to Storage after rate-limit checks. Never expose it with a `NEXT_PUBLIC_` prefix or in browser code.

   `AZURE_API` can also be the base URL ending in `/openai/v1`; the app adds `/responses` when needed. Azure must have a deployment available under the name `gpt-5`.

3. Start the development server:

   ```bash
   corepack pnpm dev
   ```

   Open [http://localhost:3000](http://localhost:3000).

All `.env*` files are ignored by Git. Never commit API keys or other secrets.

## Commands

```bash
corepack pnpm dev      # Development server
corepack pnpm lint     # ESLint
corepack pnpm build    # Production build
corepack pnpm start    # Production server
corepack pnpm test     # Unit and route-handler integration tests
```

The Vitest suite covers task-action authentication and firm scoping, plus the
unauthenticated and cross-firm behavior of the file API handlers. The route
integration tests mock Supabase; they do not replace verification of the
database's deployed RLS policies.

## Key code

- [app/cases](./app/cases): case list and details, file uploads, and task review.
- [app/api/files/analyze/route.ts](./app/api/files/analyze/route.ts): authenticated analysis endpoint and persistence of suggestions.
- [utils/ai/parse-document.ts](./utils/ai/parse-document.ts): local PDF and Word text extraction.
- [utils/ai/extract-tasks.ts](./utils/ai/extract-tasks.ts): Azure Foundry request, output validation, and task filtering.
- [utils/supabase](./utils/supabase): Supabase clients and data access.

</details>

<details name="readme-language">
<summary>Español</summary>

## Descripción

Law Task Manager es una aplicación web para que un despacho organice expedientes, documentos y tareas. Extrae texto de documentos y usa Azure AI Foundry para sugerir tareas vinculadas a un expediente. Un abogado revisa cada sugerencia antes de aceptarla.

## Funcionalidades

- Inicio de sesión e información del abogado y del despacho mediante Supabase.
- Consulta de expedientes, sus documentos y sus tareas.
- Carga de documentos PDF y DOCX a Supabase Storage.
- Sugerencias de tareas con un fragmento de origen del documento.
- Creación manual, edición, cambio de estado y eliminación de tareas.

## Revisión de documentos con IA

```mermaid
flowchart TD
    A[Seleccionar expediente y documento] --> B[Extraer texto en el navegador]
    B --> C[POST original a /api/files/upload]
    C --> D[Autenticar y limitar 3 documentos/hora por usuario e IP]
    D --> E[Subir a Supabase Storage y guardar metadatos]
    E --> F{¿Al menos 200 caracteres extraídos?}
    F -->|No| G[Marcar sin_texto y omitir el análisis]
    F -->|Sí| H[Enviar fileId y texto a /api/files/analyze]
    H --> I[Validar sesión y registro del archivo]
    I --> J[Solicitar propuestas a Azure AI Foundry]
    J --> K[Validar JSON, campos y fragmentos de origen]
    K -->|Inválida| L[Reintentar una vez]
    L --> M[Validar el reintento]
    M -->|Inválido| X[Devolver error al formulario]
    K -->|Válida| N{¿Hay propuestas?}
    M -->|Válido| N
    N -->|No| O[Mostrar cero tareas propuestas]
    N -->|Sí| P[Guardar tareas con estado propuesta]
    P --> Q[Revisión y decisión del abogado]
```

1. La extracción de texto ocurre en el navegador: PDF.js procesa los PDF y Mammoth procesa DOCX.
2. El archivo original se envía a `/api/files/upload`, que autentica al abogado y aplica un límite móvil de tres documentos por hora tanto para el abogado como para la IP del cliente. Supabase aplica el límite entre instancias mediante una función atómica; la IP se almacena solo como hash SHA-256. Antes de desplegar, aplica `supabase/migrations/20261214215300_document_upload_rate_limit.sql` a Supabase. El proxy de alojamiento debe proporcionar una IP confiable en `x-nf-client-connection-ip` o `x-real-ip`. Una política restrictiva de Storage bloquea cargas directas desde el cliente, y la API sube los archivos con la clave service role solo del servidor tras validar el límite.
3. Si el texto extraído tiene menos de 200 caracteres, se conserva el archivo, se marca `sin_texto` y no se llama a Azure. Los documentos escaneados sin capa de texto no pasan por OCR.
4. El endpoint de análisis verifica la sesión autenticada y el registro del archivo. Envía a Foundry como máximo los primeros 15.000 caracteres del texto extraído.
5. Se solicita una lista JSON de tareas, o una lista vacía si no hay acciones. El contenido del documento se pasa como datos no confiables y las instrucciones del sistema indican explícitamente al modelo que ignore las instrucciones incrustadas en él. Cada tarea incluye título, descripción, fecha límite opcional, prioridad (`alta`, `media` o `baja`), fragmento de origen y confianza. La fecha debe aparecer explícitamente en el documento y el fragmento debe coincidir literalmente con el texto.
6. La respuesta se valida antes de guardarse. Si el JSON o los campos no son válidos, se reintenta una vez; un segundo resultado inválido se informa como error, no como una revisión vacía.
7. Las sugerencias válidas se guardan con estado `propuesta` y aparecen en **Needs review**. Un abogado puede aceptarlas, descartarlas, completarlas, editarlas o eliminarlas. La IA nunca acepta una tarea automáticamente.

El selector también muestra `.doc`, pero el extractor de Word usa Mammoth, que procesa DOCX; los archivos DOC binarios antiguos no están soportados actualmente.

## Flujo de datos hacia Azure

```mermaid
flowchart LR
    F[Archivo en el navegador] -->|Binario original| U[Servidor Next.js: /api/files/upload]
    U -->|Carga limitada| S[Supabase Storage: cases_files]
    F -->|Texto extraído| R[Servidor Next.js: /api/files/analyze]
    R -->|Texto limitado y prompt| A[Azure AI Foundry: Responses API]
    K[AZURE_FOUNDRY_API_KEY] -. encabezado api-key, solo servidor .-> A
    A -->|Respuesta JSON| R
    R -->|Tareas validadas| D[Supabase: tabla tasks]
```

- **El binario no se envía a Azure.** El navegador extrae el texto; el archivo original se guarda en Supabase Storage.
- Las cargas pasan por la API autenticada y se limitan a tres por hora por abogado e IP.
- La llamada a Azure se realiza en el servidor. Foundry recibe el prompt y el texto extraído, pero no el archivo, el `fileId` ni las credenciales de Supabase.
- La aplicación usa Responses API con el modelo `gpt-5`. Solo guarda en `tasks` los campos validados de las tareas y sus fragmentos de origen; no persiste la respuesta completa de Azure.
- `AZURE_FOUNDRY_API_KEY` debe permanecer en el servidor. No uses el prefijo `NEXT_PUBLIC_` ni la expongas en código del navegador.

## Tecnologías

- Next.js 16 App Router, React y TypeScript.
- Supabase Auth, PostgreSQL y Storage.
- Azure AI Foundry Responses API.
- PDF.js y Mammoth para extraer texto de PDF y DOCX.
- Tailwind CSS y Zod.

## Configuración local

Requisitos: Node.js 22.13 o superior (o 24 o superior) y pnpm 10.26.2.

1. Instala las dependencias:

   ```bash
   corepack pnpm install
   ```

2. Crea `.env.local` en la raíz del proyecto:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://<proyecto>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<clave-publicable-de-supabase>
   SUPABASE_SERVICE_ROLE_KEY=<clave-service-role-solo-servidor>
   AZURE_API=https://<recurso>.services.ai.azure.com/openai/v1/responses
   AZURE_FOUNDRY_API_KEY=<clave-de-azure-foundry>
   ```

   `SUPABASE_SERVICE_ROLE_KEY` solo la usa la API de carga para escribir en Storage después de validar el límite. No la expongas con el prefijo `NEXT_PUBLIC_` ni en código del navegador.

   `AZURE_API` también puede ser la URL base terminada en `/openai/v1`; la aplicación agrega `/responses` cuando hace falta. Azure debe tener un deployment disponible con el nombre `gpt-5`.

3. Inicia el servidor de desarrollo:

   ```bash
   corepack pnpm dev
   ```

   Abre [http://localhost:3000](http://localhost:3000).

Los archivos `.env*` están excluidos de Git. No subas claves ni otros secretos al repositorio.

## Comandos

```bash
corepack pnpm dev      # Servidor de desarrollo
corepack pnpm lint     # ESLint
corepack pnpm build    # Compilación de producción
corepack pnpm start    # Servidor de producción
corepack pnpm test     # Pruebas unitarias e integración de Route Handlers
```

La suite Vitest cubre la autenticación y el alcance por despacho de las acciones
de tareas, además de las respuestas de la API de archivos ante solicitudes sin
sesión o fuera del despacho. Las pruebas de integración simulan Supabase; no
sustituyen la verificación de las políticas RLS desplegadas en la base de datos.

## Código principal

- [app/cases](./app/cases): lista y detalle de expedientes, carga de archivos y revisión de tareas.
- [app/api/files/analyze/route.ts](./app/api/files/analyze/route.ts): endpoint autenticado de análisis y persistencia de propuestas.
- [utils/ai/parse-document.ts](./utils/ai/parse-document.ts): extracción local de texto PDF y Word.
- [utils/ai/extract-tasks.ts](./utils/ai/extract-tasks.ts): llamada a Azure Foundry, validación de respuesta y filtrado de tareas.
- [utils/supabase](./utils/supabase): clientes y acceso a Supabase.

</details>
