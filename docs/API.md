# Light LLM local API

Light LLM exposes an OpenAI-compatible HTTP API on the same port as the web UI (default `http://localhost:3000`). The API page inside the app shows live base URLs, model ids, copyable curl examples and the current auth mode.

- Base URL: `http://localhost:<port>/v1`
- Content type: `application/json`
- Models are referenced by installed id, e.g. `qwen2.5-3b:Q4_K_M`. If `model` is omitted on chat/embeddings, Light LLM uses the loaded model, else the first installed model.
- One generation runs at a time on the machine. Concurrent chat/embedding requests while generating return HTTP `429` with code `busy`; retry after the current response finishes.

## Authentication

Auth is **off by default** (convenient for local tools). To require a key, open **Settings → Local API → Require API key**. Then send either:

```
Authorization: Bearer ll_...
x-api-key: ll_...
```

The key is generated locally and can be copied or regenerated in Settings (regenerating invalidates the old key immediately). The `/api/*` management endpoints used by the UI are not protected by the API key; they listen on the same local port, so do not expose that port to an untrusted network. When auth is required and the key is missing or wrong, `/v1/*` returns `401`:

```json
{"error":{"message":"Incorrect API key provided. Set Authorization: Bearer <key> with the key from Light LLM Settings → Local API.","type":"invalid_request_error","param":null,"code":"invalid_api_key"}}
```

## Endpoints

### `GET /v1/models`

Lists installed models.

```bash
curl http://localhost:3000/v1/models
```

```json
{
  "object": "list",
  "data": [
    {
      "id": "qwen2.5-3b:Q4_K_M",
      "object": "model",
      "created": 1797555000,
      "owned_by": "light-llm",
      "name": "Qwen2.5 3B Instruct Q4_K_M",
      "quant": "Q4_K_M"
    }
  ]
}
```

### `GET /v1/models/:id`

Returns one installed model object, or `404` with code `model_not_found`. Model ids contain `:`, so URL-encode them in paths if your client is strict: `/v1/models/qwen2.5-3b%3AQ4_K_M`.

### `POST /v1/chat/completions`

OpenAI-compatible chat completions. Supports `stream: true|false`.

Request fields:

| Field | Type | Notes |
|---|---|---|
| `model` | string | Optional installed model id |
| `messages` | array | Required, non-empty. Roles: `system`, `developer` (mapped to system), `user`, `assistant`. `content` may be a string or an array of `{type:"text", text}` parts. The last message must be a non-empty user message. |
| `max_tokens` / `max_completion_tokens` | number | Output limit (1–8192; also clamped to the loaded context). |
| `temperature` | number | 0–2; default from the engine plan (0.7 when omitted). |
| `top_p` | number | 0.05–1 |
| `top_k` (or `topK`) | number | 0–500 |
| `repeat_penalty` | number | 0.8–1.5; enabled when above 1.0 (default 1.1 for API calls) |
| `seed` | number | Optional |
| `stream` | boolean | SSE streaming |
| `stream_options.include_usage` | boolean | Include usage in the final chunk and an extra usage-only chunk when streaming |
| `lightllm_system_prompt` | string | Optional Light LLM extension to prepend a system message |

Not supported: `n > 1` returns `400 unsupported_parameter`; `stop` sequences and `frequency_penalty` / `presence_penalty` fields are not implemented.

Non-streaming example (verified):

```bash
curl http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "smollm2-135m:Q4_K_M",
    "messages": [
      {"role": "system", "content": "Answer very briefly."},
      {"role": "user", "content": "What is the capital of France?"}
    ],
    "max_tokens": 12,
    "temperature": 0
  }'
```

Observed response (trimmed):

```json
{
  "id": "chatcmpl-a89...",
  "object": "chat.completion",
  "created": 1797556373,
  "model": "smollm2-135m:Q4_K_M",
  "choices": [
    {
      "index": 0,
      "message": {"role": "assistant", "content": "The capital of France is Paris."},
      "finish_reason": "stop"
    }
  ],
  "usage": {"prompt_tokens": 26, "completion_tokens": 7, "total_tokens": 33},
  "lightllm": {
    "time_to_first_token_ms": 76,
    "tokens_per_second": 132.65,
    "quant": "Q4_K_M",
    "stop_reason": "eogToken"
  }
}
```

Streaming example:

```bash
curl -N http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "smollm2-135m:Q4_K_M",
    "messages": [{"role": "user", "content": "Count from one to five."}],
    "max_tokens": 12,
    "temperature": 0,
    "stream": true
  }'
```

Streaming sends `data: {chat.completion.chunk ...}` lines with `choices[0].delta.content`, then a final chunk with `finish_reason` (usage is included only when `stream_options.include_usage` is true), then `data: [DONE]`. If the client disconnects, the generation is aborted to free the CPU/RAM. `finish_reason` is `length` when the token limit is reached, otherwise `stop`. In a quick 7-token answer the short generation window makes `tokens_per_second` noisy and high; compare longer runs with the benchmark runner.

If the requested model is not installed, the response is `404 model_not_found`. Models are loaded automatically with the optimizer's execution plan for this machine; if the model is not practical here, the request fails with `409 not_practical` and the planner's reason.

### `POST /v1/embeddings`

Computes float embeddings using the loaded (or specified) installed model. Availability and quality depend on the model architecture; general chat models produce embeddings but are not dedicated embedding models.

```bash
curl http://localhost:3000/v1/embeddings \
  -H "Content-Type: application/json" \
  -d '{"model": "smollm2-135m:Q4_K_M", "input": ["hello world", "a second sentence"]}'
```

- `input`: string or array of strings (non-empty).
- `encoding_format`: only `"float"` is supported.
- Response: `{ "object": "list", "data": [{ "object": "embedding", "index": 0, "embedding": [...] }, ...], "model": "...", "usage": { "prompt_tokens": n, "total_tokens": n } }`.
- Vectors are **L2-normalized to unit length**, so cosine similarity equals a dot product (consistent with OpenAI embeddings).
- Observed: SmolLM2 135M returned 576-dimensional vectors and Qwen2.5 1.5B returned 1536-dimensional vectors; both had L2 norm 1.000000, and the two test sentences with Qwen2.5 1.5B had cosine similarity 0.745.

## Errors

Errors follow the OpenAI envelope:

```json
{"error":{"message":"...","type":"invalid_request_error","param":null,"code":"..."}}
```

Common HTTP codes: `400` invalid request/JSON, `401 invalid_api_key`, `404 model_not_found`, `409 busy`/`not_practical`/`file_missing`, `429 busy`, `500 server_error`. Unknown `/v1/*` routes return `404 unknown_route`.

## Management API (used by the web UI)

The UI talks to `/api/*` on the same server. These routes are useful for scripting; they are not OpenAI-compatible and not key-protected:

| Method & path | Purpose |
|---|---|
| `GET /api/health` | Version/time |
| `GET /api/hardware?force=1` | Hardware scan + recommendation |
| `POST /api/hardware/optimize` | Run optimization and save `lastOptimizedAt` |
| `GET /api/models` | Catalog with variants, compatibility and recommendation |
| `POST /api/downloads` `{variantId}` | Start a download |
| `GET /api/downloads` | Active downloads + installed models |
| `POST /api/downloads/:id/pause` · `/resume` | Pause / resume |
| `DELETE /api/downloads/:id` | Cancel and remove partial files |
| `POST /api/models/import` | Import a local GGUF (`path`, optional `name`, `copy`) |
| `DELETE /api/models/:id` | Remove an installed model entry |
| `GET /api/engine` · `POST /api/engine/load` · `POST /api/engine/unload` | Engine state and control |
| `GET /api/conversations` · `POST /api/conversations` · `GET/PATCH/DELETE /api/conversations/:id` · `DELETE /api/conversations` | Conversation history |
| `POST /api/chat/stream` | SSE chat used by the UI (includes conversation persistence) |
| `POST /api/chat/stop` | Stop the current generation |
| `GET /api/metrics` | System and engine metrics for the dashboard |
| `GET /api/benchmarks` · `POST /api/benchmarks/run` · `DELETE /api/benchmarks/:id` | Benchmark history and runner |
| `GET/PATCH /api/settings` · `POST /api/settings/api-key` | Settings and API key regeneration |

`POST /api/benchmarks/run` body: `{ "modelIds": ["id", ...], "prompt": "...", "maxTokens": 64 }` (8–256 tokens, up to 8 models).
