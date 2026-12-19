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
    A[Select a case and document] --> B[POST original file to /api/files/upload]
    B --> C[Authenticate, verify case, and limit uploads to 3 per hour per lawyer and IP]
    C --> D[Extract text on the server]
    D --> E[Upload original to Supabase Storage and save file metadata]
    E --> F[POST fileId only to /api/files/analyze]
    F --> G[Verify lawyer, firm, case, and stored path]
    G --> H[Download original from Storage and extract text again]
    H --> I{At least 200 extracted characters?}
    I -->|No| J[Set sin_texto and skip AI analysis]
    I -->|Yes| K[Send server-extracted text to Azure AI Foundry]
    K --> L[Validate JSON, fields, and source excerpts]
    L -->|Invalid| M[Retry once]
    M --> N[Validate the retry]
    N -->|Invalid| X[Return an error to the form]
    L -->|Valid| O{Any suggestions?}
    N -->|Valid| O
    O -->|No| P[Show zero proposed tasks]
    O -->|Yes| Q[Save tasks with proposed status]
    Q --> R[Lawyer reviews and decides]
```

1. The browser uploads only the original document to `/api/files/upload`; it does not extract text for AI analysis. The server validates and extracts text from PDFs with PDF.js and DOCX files with Mammoth.
2. The upload endpoint authenticates the lawyer, verifies the case belongs to the lawyer's firm, and enforces a rolling limit of three documents per hour for both the lawyer and client IP. Documents are limited to 10 MiB. Supabase enforces the rate limit across app instances using an atomic database function; the IP is stored only as a SHA-256 hash. Apply `supabase/migrations/20261214215300_document_upload_rate_limit.sql`, `supabase/migrations/20261216180000_protect_uploaded_document_integrity.sql`, and `supabase/migrations/20261217090000_limit_document_analysis.sql` before deploying. The hosting proxy must provide a trustworthy client IP in `x-nf-client-connection-ip` or `x-real-ip`. Restrictive Storage policies block direct client uploads and updates; the API writes with the server-only service role key.
3. After upload, the browser sends only `fileId` to `/api/files/analyze`. The server verifies the lawyer, firm, case, and stored path, downloads the original object, checks its size against the file record, and extracts the text again from that object. The analysis request body is capped at 1 KiB. Supabase atomically limits new analyses to three per hour per lawyer and claims each file once. Repeating a completed request returns its saved result without another Azure call; concurrent requests receive HTTP 202. Connectivity failures can be retried on the same file and consume another quota slot; other failures require uploading the document again. A five-minute lease allows abandoned claims to be recovered.
4. Document processing is bounded to 10 MiB per file, 100 PDF pages, 20 MiB of uncompressed DOCX entries, 10 seconds for extraction, and 15,000 characters sent to the model. The Azure request has a 15-second timeout; analysis runs with a 60-second route limit. Malformed or unsupported documents return an explicit error and are not sent to Azure.
5. If the extracted text is shorter than 200 characters, the file is kept, its status is set to `sin_texto`, and Azure is not called. Scanned documents without a text layer are not OCR-processed.
6. The model is asked for a JSON array of tasks, or an empty array if it finds no actionable items. Document contents are passed as untrusted data; system instructions explicitly tell the model to ignore instructions embedded in the document. Each task includes a title, description, optional due date, priority (`alta`, `media`, or `baja`), source excerpt, and confidence. Dates must be explicit in the document, and each excerpt must match the text verbatim.
7. The response is validated before it is saved. Invalid JSON or fields trigger one retry; a second invalid response is reported as an error rather than as an empty review.
8. Valid suggestions are saved with status `propuesta` and appear under **Needs review**. A lawyer can accept, discard, complete, edit, or delete them. The AI never accepts a task automatically.

Only PDF and DOCX files are supported; legacy binary DOC files are not supported.

## Data flow to Azure

```mermaid
flowchart LR
    F[File in browser] -->|Original binary| U[Next.js server: /api/files/upload]
    U -->|Rate-limited upload| S[Supabase Storage: cases_files]
    F -->|fileId only| R[Next.js server: /api/files/analyze]
    R -->|Download and extract original| S
    R -->|Limited server-extracted text| A[Azure AI Foundry: Responses API]
    K[AZURE_FOUNDRY_API_KEY] -. api-key header, server only .-> A
    A -->|JSON response| R
    R -->|Validated tasks| D[Supabase: tasks table]
```

- **The file binary is not sent to Azure.** The original file is stored in Supabase Storage, and the server extracts text from it.
- Only `fileId` is sent to the analysis endpoint. The server downloads the original document and extracts the text it sends to Azure.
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
    A[Seleccionar expediente y documento] --> B[POST original a /api/files/upload]
    B --> C[Autenticar, validar expediente y limitar a 3 cargas por hora por abogado e IP]
    C --> D[Extraer texto en el servidor]
    D --> E[Subir el original a Supabase Storage y guardar metadatos]
    E --> F[Enviar solo fileId a /api/files/analyze]
    F --> G[Validar abogado, despacho, expediente y ruta almacenada]
    G --> H[Descargar el original de Storage y extraer texto de nuevo]
    H --> I{¿Al menos 200 caracteres extraídos?}
    I -->|No| J[Marcar sin_texto y omitir el análisis de IA]
    I -->|Sí| K[Enviar texto extraído en el servidor a Azure AI Foundry]
    K --> L[Validar JSON, campos y fragmentos de origen]
    L -->|Inválida| M[Reintentar una vez]
    M --> N[Validar el reintento]
    N -->|Inválido| X[Devolver un error al formulario]
    L -->|Válida| O{¿Hay propuestas?}
    N -->|Válido| O
    O -->|No| P[Mostrar cero tareas propuestas]
    O -->|Sí| Q[Guardar tareas con estado propuesta]
    Q --> R[Revisión y decisión del abogado]
```

1. El navegador solo sube el documento original a `/api/files/upload`; no extrae el texto para el análisis. El servidor valida y extrae texto de PDF con PDF.js y DOCX con Mammoth.
2. El endpoint de carga autentica al abogado, comprueba que el expediente pertenezca a su despacho y limita a tres documentos por hora tanto por abogado como por IP. El tamaño máximo es 10 MiB. Supabase aplica el límite entre instancias mediante una función atómica y guarda únicamente el hash SHA-256 de la IP. Antes de desplegar, aplica `supabase/migrations/20261214215300_document_upload_rate_limit.sql` y `supabase/migrations/20261216180000_protect_uploaded_document_integrity.sql`. El proxy debe proporcionar una IP confiable en `x-nf-client-connection-ip` o `x-real-ip`. Las políticas restrictivas de Storage bloquean cargas y modificaciones directas del cliente; la API escribe con la clave service role solo del servidor.
3. Tras subir el archivo, el navegador envía únicamente `fileId` a `/api/files/analyze`. El servidor valida abogado, despacho, expediente y ruta almacenada; descarga el original, compara su tamaño con el registro y vuelve a extraer el texto del objeto. El cuerpo de la solicitud de análisis está limitado a 1 KiB.
4. El procesamiento se limita a 10 MiB por archivo, 100 páginas PDF, 20 MiB de entradas DOCX descomprimidas, 10 segundos para extraer y 15.000 caracteres enviados al modelo. Azure tiene un timeout de 15 segundos y la ruta de análisis un límite de 60 segundos. Los documentos malformados o no compatibles devuelven un error explícito y no se envían a Azure.
5. Si el texto extraído tiene menos de 200 caracteres, se conserva el archivo, se marca `sin_texto` y no se llama a Azure. Los documentos escaneados sin capa de texto no pasan por OCR.
6. Se solicita una lista JSON de tareas, o una lista vacía si no hay acciones. El contenido del documento se pasa como datos no confiables y las instrucciones del sistema indican explícitamente al modelo que ignore las instrucciones incrustadas en él. Cada tarea incluye título, descripción, fecha límite opcional, prioridad (`alta`, `media` o `baja`), fragmento de origen y confianza. La fecha debe aparecer explícitamente en el documento y el fragmento debe coincidir literalmente con el texto.
7. La respuesta se valida antes de guardarse. Si el JSON o los campos no son válidos, se reintenta una vez; un segundo resultado inválido se informa como error, no como una revisión vacía.
8. Las sugerencias válidas se guardan con estado `propuesta` y aparecen en **Needs review**. Un abogado puede aceptarlas, descartarlas, completarlas, editarlas o eliminarlas. La IA nunca acepta una tarea automáticamente.

Solo se admiten archivos PDF y DOCX; los archivos DOC binarios antiguos no están soportados.

## Flujo de datos hacia Azure

```mermaid
flowchart LR
    F[Archivo en el navegador] -->|Binario original| U[Servidor Next.js: /api/files/upload]
    U -->|Carga limitada| S[Supabase Storage: cases_files]
    F -->|Solo fileId| R[Servidor Next.js: /api/files/analyze]
    R -->|Descarga y extrae el original| S
    R -->|Texto extraído limitado| A[Azure AI Foundry: Responses API]
    K[AZURE_FOUNDRY_API_KEY] -. encabezado api-key, solo servidor .-> A
    A -->|Respuesta JSON| R
    R -->|Tareas validadas| D[Supabase: tabla tasks]
```

- **El binario no se envía a Azure.** El archivo original se guarda en Supabase Storage y el servidor extrae el texto.
- El análisis recibe solo `fileId`; el servidor descarga el original y extrae el texto que envía a Azure.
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
