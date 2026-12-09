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
    B --> C[Upload original file to Supabase Storage]
    C --> D[Save file metadata in the files table]
    D --> E{At least 200 extracted characters?}
    E -->|No| F[Set sin_texto and skip AI analysis]
    E -->|Yes| G[Send fileId and text to /api/files/analyze]
    G --> H[Check session and file record]
    H --> I[Request task suggestions from Azure AI Foundry]
    I --> J[Validate JSON, fields, and source excerpts]
    J -->|Invalid| K[Retry once]
    K --> L[Validate the retry]
    L -->|Invalid| X[Return an error to the form]
    J -->|Valid| M{Any suggestions?}
    L -->|Valid| M
    M -->|No| N[Show zero proposed tasks]
    M -->|Yes| O[Save tasks with proposed status]
    O --> P[Lawyer reviews and decides]
```

1. Text extraction runs in the browser: PDF.js handles PDFs and Mammoth handles DOCX.
2. The original file and its metadata are saved to Supabase before analysis. If the extracted text is shorter than 200 characters, the file is kept, its status is set to `sin_texto`, and Azure is not called. Scanned documents without a text layer are not OCR-processed.
3. The analysis endpoint checks the authenticated session and the file record. It sends Foundry at most the first 15,000 characters of extracted text.
4. The model is asked for a JSON array of tasks, or an empty array if it finds no actionable items. Each task includes a title, description, optional due date, priority (`alta`, `media`, or `baja`), source excerpt, and confidence. Dates must be explicit in the document, and each excerpt must match the text verbatim.
5. The response is validated before it is saved. Invalid JSON or fields trigger one retry; a second invalid response is reported as an error rather than as an empty review.
6. Valid suggestions are saved with status `propuesta` and appear under **Needs review**. A lawyer can accept, discard, complete, edit, or delete them. The AI never accepts a task automatically.

The file picker also lists `.doc`, but the current Word extractor uses Mammoth, which supports DOCX; legacy binary DOC files are not currently supported.

## Data flow to Azure

```mermaid
flowchart LR
    F[File in browser] -->|Original binary| S[Supabase Storage: cases_files]
    F -->|Extracted text| R[Next.js server: /api/files/analyze]
    R -->|Limited text and prompt| A[Azure AI Foundry: Responses API]
    K[AZURE_FOUNDRY_API_KEY] -. api-key header, server only .-> A
    A -->|JSON response| R
    R -->|Validated tasks| D[Supabase: tasks table]
```

- **The file binary is not sent to Azure.** The browser extracts text; the original file is stored in Supabase Storage.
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
   AZURE_API=https://<resource>.services.ai.azure.com/openai/v1/responses
   AZURE_FOUNDRY_API_KEY=<azure-foundry-api-key>
   ```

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
```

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
    B --> C[Subir archivo original a Supabase Storage]
    C --> D[Guardar metadatos en la tabla files]
    D --> E{¿Al menos 200 caracteres extraídos?}
    E -->|No| F[Marcar sin_texto y omitir el análisis]
    E -->|Sí| G[Enviar fileId y texto a /api/files/analyze]
    G --> H[Validar sesión y registro del archivo]
    H --> I[Solicitar propuestas a Azure AI Foundry]
    I --> J[Validar JSON, campos y fragmentos de origen]
    J -->|Inválida| K[Reintentar una vez]
    K --> L[Validar el reintento]
    L -->|Inválido| X[Devolver error al formulario]
    J -->|Válida| M{¿Hay propuestas?}
    L -->|Válido| M
    M -->|No| N[Mostrar cero tareas propuestas]
    M -->|Sí| O[Guardar tareas con estado propuesta]
    O --> P[Revisión y decisión del abogado]
```

1. La extracción de texto ocurre en el navegador: PDF.js procesa los PDF y Mammoth procesa DOCX.
2. El archivo original y sus metadatos se guardan en Supabase antes del análisis. Si el texto extraído tiene menos de 200 caracteres, se conserva el archivo, se marca `sin_texto` y no se llama a Azure. Los documentos escaneados sin capa de texto no pasan por OCR.
3. El endpoint de análisis verifica la sesión autenticada y el registro del archivo. Envía a Foundry como máximo los primeros 15.000 caracteres del texto extraído.
4. Se solicita una lista JSON de tareas, o una lista vacía si no hay acciones. Cada tarea incluye título, descripción, fecha límite opcional, prioridad (`alta`, `media` o `baja`), fragmento de origen y confianza. La fecha debe aparecer explícitamente en el documento y el fragmento debe coincidir literalmente con el texto.
5. La respuesta se valida antes de guardarse. Si el JSON o los campos no son válidos, se reintenta una vez; un segundo resultado inválido se informa como error, no como una revisión vacía.
6. Las sugerencias válidas se guardan con estado `propuesta` y aparecen en **Needs review**. Un abogado puede aceptarlas, descartarlas, completarlas, editarlas o eliminarlas. La IA nunca acepta una tarea automáticamente.

El selector también muestra `.doc`, pero el extractor de Word usa Mammoth, que procesa DOCX; los archivos DOC binarios antiguos no están soportados actualmente.

## Flujo de datos hacia Azure

```mermaid
flowchart LR
    F[Archivo en el navegador] -->|Binario original| S[Supabase Storage: cases_files]
    F -->|Texto extraído| R[Servidor Next.js: /api/files/analyze]
    R -->|Texto limitado y prompt| A[Azure AI Foundry: Responses API]
    K[AZURE_FOUNDRY_API_KEY] -. encabezado api-key, solo servidor .-> A
    A -->|Respuesta JSON| R
    R -->|Tareas validadas| D[Supabase: tabla tasks]
```

- **El binario no se envía a Azure.** El navegador extrae el texto; el archivo original se guarda en Supabase Storage.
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
   AZURE_API=https://<recurso>.services.ai.azure.com/openai/v1/responses
   AZURE_FOUNDRY_API_KEY=<clave-de-azure-foundry>
   ```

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
```

## Código principal

- [app/cases](./app/cases): lista y detalle de expedientes, carga de archivos y revisión de tareas.
- [app/api/files/analyze/route.ts](./app/api/files/analyze/route.ts): endpoint autenticado de análisis y persistencia de propuestas.
- [utils/ai/parse-document.ts](./utils/ai/parse-document.ts): extracción local de texto PDF y Word.
- [utils/ai/extract-tasks.ts](./utils/ai/extract-tasks.ts): llamada a Azure Foundry, validación de respuesta y filtrado de tareas.
- [utils/supabase](./utils/supabase): clientes y acceso a Supabase.

</details>
