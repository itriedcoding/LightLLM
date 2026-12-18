import { useMemo, useState } from "react";
import { ArrowUpRight, BookOpen, Braces, Globe, Info, KeyRound, Lock, Server, ShieldCheck, Terminal, Unlock } from "lucide-react";
import { useApp } from "../store";
import { CopyButton, PageHeader, Segmented } from "../components/ui";

type Lang = "curl" | "curl-stream" | "python" | "javascript";

const LANGS: Array<{ value: Lang; label: string }> = [
  { value: "curl", label: "cURL" },
  { value: "curl-stream", label: "cURL stream" },
  { value: "python", label: "Python" },
  { value: "javascript", label: "JavaScript" },
];

function methodClass(method: string): string {
  return method === "GET" ? "method-get" : "method-post";
}

export function ApiPage() {
  const { settings, installed, navigate } = useApp();
  const [lang, setLang] = useState<Lang>("curl");

  const port = settings?.effectivePort ?? 3000;
  const bindHost = settings?.bindHost ?? "0.0.0.0";
  const localOnlyBind = bindHost === "127.0.0.1" || bindHost === "localhost" || bindHost === "::1";
  const listensAll = bindHost === "0.0.0.0" || bindHost === "::";
  const localBase = `http://localhost:${port}/v1`;
  const remoteOrigin = typeof window !== "undefined" ? window.location.origin : "";
  const isLocalPage = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(remoteOrigin);
  const base = isLocalPage ? localBase : `${remoteOrigin}/v1`;
  const authOn = Boolean(settings?.apiAuthEnabled);

  const usable = installed.filter((m) => m.exists !== false);
  const exampleModel = usable[0]?.id ?? "your-model-id";

  const snippets = useMemo(() => {
    const authHeaderCurl = authOn ? ' \\\n  -H "Authorization: Bearer YOUR_API_KEY"' : "";
    const curl = `curl ${base}/chat/completions \\
  -H "Content-Type: application/json"${authHeaderCurl} \\
  -d '{
    "model": "${exampleModel}",
    "messages": [
      {"role": "user", "content": "Explain memory mapping in one sentence."}
    ],
    "max_tokens": 128
  }'`;

    const curlStream = `curl -N ${base}/chat/completions \\
  -H "Content-Type: application/json"${authHeaderCurl} \\
  -d '{
    "model": "${exampleModel}",
    "messages": [
      {"role": "user", "content": "Write a haiku about old laptops."}
    ],
    "max_tokens": 128,
    "stream": true,
    "stream_options": {"include_usage": true}
  }'`;

    const python = `from openai import OpenAI

client = OpenAI(
    base_url="${base}",
    api_key=${authOn ? '"YOUR_API_KEY"' : '"not-needed"  # any non-empty string when auth is off'},
)

response = client.chat.completions.create(
    model="${exampleModel}",
    messages=[
        {"role": "user", "content": "Explain memory mapping in one sentence."}
    ],
    max_tokens=128,
    temperature=0.7,
)

print(response.choices[0].message.content)
print(response.usage)`;

    const javascript = `const res = await fetch("${base}/chat/completions", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",${authOn ? '\n    Authorization: "Bearer YOUR_API_KEY",' : ""}
  },
  body: JSON.stringify({
    model: "${exampleModel}",
    messages: [
      { role: "user", content: "Explain memory mapping in one sentence." }
    ],
    max_tokens: 128,
    temperature: 0.7,
  }),
});

if (!res.ok) throw new Error((await res.json()).error.message);
const data = await res.json();
console.log(data.choices[0].message.content);
console.log(data.usage);`;

    const embedCurl = `curl ${base}/embeddings \\
  -H "Content-Type: application/json"${authHeaderCurl} \\
  -d '{
    "model": "${exampleModel}",
    "input": ["memory mapping", "quantization"]
  }'`;

    return { curl, curlStream, python, javascript, embedCurl };
  }, [authOn, base, exampleModel]);

  const activeSnippet = lang === "curl" ? snippets.curl : lang === "curl-stream" ? snippets.curlStream : lang === "python" ? snippets.python : snippets.javascript;
  const langNote: Record<Lang, string> = {
    curl: "One request, one JSON response. The response also includes a lightllm block with time to first token and tokens per second.",
    "curl-stream": "Server-sent events. Each line is a data: chunk with delta.content; the stream ends with data: [DONE]. -N disables curl buffering.",
    python: "Uses the official OpenAI Python SDK pointed at Light LLM. When authentication is off, the SDK still needs any non-empty api_key string.",
    javascript: "Works in modern browsers and Node.js 18+. Set stream: true and read response.body as a stream for incremental tokens.",
  };

  return (
    <div className="api-page">
      <PageHeader
        title="API"
        description="An OpenAI-compatible local API for your apps, coding agents and scripts. It uses the same models and optimizer as the chat app."
      />

      <div className="api-top">
        <div className="api-card">
          <div className="api-card-icon"><Globe size={16} /></div>
          <div className="api-card-label">Base URL</div>
          <div className="api-base-row">
            <code className="api-base">{base}</code>
            <CopyButton text={base} />
          </div>
          <p className="api-card-hint">
            {isLocalPage
              ? `Use this from apps on this computer. Port ${port} comes from Settings.`
              : `This page is open through a remote address, so the base URL uses it. From apps on the same computer, use ${localBase}.`}
          </p>
        </div>

        <div className="api-card">
          <div className="api-card-icon">{authOn ? <Lock size={16} /> : <Unlock size={16} />}</div>
          <div className="api-card-label">Authentication</div>
          <div className="api-auth-row">
            <span className={`badge ${authOn ? "badge-runs-well" : "badge-neutral"}`}>{authOn ? "API key required" : "No key required"}</span>
            <button type="button" className="link-btn" onClick={() => navigate("settings")}>Change in Settings <ArrowUpRight size={12} /></button>
          </div>
          <p className="api-card-hint">
            {authOn
              ? "Send Authorization: Bearer <your key>, or x-api-key: <your key>. Copy the key from Settings → Local API. Replace YOUR_API_KEY in the examples."
              : "Authentication is off, so requests need no key. You can require a key in Settings → Local API."}
          </p>
        </div>

        <div className="api-card">
          <div className="api-card-icon"><Server size={16} /></div>
          <div className="api-card-label">Server</div>
          <div className="api-server-rows">
            <div><span>Port</span><strong>{port}</strong></div>
            <div><span>Bind address</span><strong>{listensAll ? `${bindHost} (all interfaces)` : localOnlyBind ? `${bindHost} (local only)` : bindHost}</strong></div>
            <div><span>Installed models</span><strong>{usable.length}</strong></div>
            <div><span>Default model</span><strong className="api-server-model">{usable[0]?.name ?? "None installed"}</strong></div>
          </div>
          <p className="api-card-hint">Requests can omit model; Light LLM uses the loaded model, or the first installed one.</p>
        </div>
      </div>

      <div className="api-notice">
        <ShieldCheck size={16} />
        <p>
          {localOnlyBind ? (
            <>
              <strong>Network note:</strong> the Light LLM server listens only on {bindHost}:{port} on this machine. Other devices cannot connect to that port directly. Use an SSH tunnel or put an HTTPS reverse proxy with a login in front. Change the bind address with <code>LIGHTLLM_HOST</code> if you need direct access.
            </>
          ) : (
            <>
              <strong>Network note:</strong> {listensAll ? "the Light LLM server listens on all network interfaces" : `the Light LLM server listens on ${bindHost}:${port}`}, so other devices that can reach {listensAll ? `port ${port}` : `${bindHost}:${port}`} can open the app and call the API. With authentication off, anyone who can reach that address can use your models. Turn on <em>Require API key</em> in Settings on shared or public networks. This API does not use TLS; put it behind a reverse proxy if you need HTTPS.
            </>
          )}
        </p>
      </div>

      <section className="section">
        <div className="section-head">
          <div>
            <h2 className="section-title">Quickstart</h2>
            <p className="section-sub">
              {usable.length
                ? `Examples use your installed model ${usable[0]?.name} (${usable[0]?.quant}). List ids with GET /v1/models.`
                : "No model is installed yet. The examples use a placeholder model id; install one and call GET /v1/models to see real ids."}
            </p>
          </div>
          <Segmented<Lang> value={lang} onChange={setLang} options={LANGS} size="sm" />
        </div>
        <div className="code-example">
          <div className="code-example-head">
            <span className="code-example-title"><Terminal size={13} /> {LANGS.find((l) => l.value === lang)?.label} · POST /v1/chat/completions</span>
            <CopyButton text={activeSnippet} label="Copy" className="copy-on-light" />
          </div>
          <pre className="code-example-body"><code>{activeSnippet}</code></pre>
        </div>
        <p className="api-lang-note">{langNote[lang]}</p>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2 className="section-title">Endpoints</h2>
            <p className="section-sub">Four endpoints cover chat, model discovery and embeddings. Errors use the OpenAI error envelope.</p>
          </div>
        </div>

        <div className="endpoint-list">
          <article className="endpoint-card">
            <div className="endpoint-head">
              <span className={`method-badge ${methodClass("GET")}`}>GET</span>
              <code className="endpoint-path">/v1/models</code>
            </div>
            <p className="endpoint-desc">List every installed model in OpenAI list format. Each entry includes id, name, quant and creation time.</p>
            <div className="endpoint-meta">No parameters · returns <code>{`{ object: "list", data: [...] }`}</code></div>
          </article>

          <article className="endpoint-card">
            <div className="endpoint-head">
              <span className={`method-badge ${methodClass("GET")}`}>GET</span>
              <code className="endpoint-path">/v1/models/&#123;id&#125;</code>
            </div>
            <p className="endpoint-desc">Retrieve one installed model. The id can be the full id (for example <code>qwen2.5-3b:Q4_K_M</code>) or a unique model name.</p>
            <div className="endpoint-meta">Unknown id returns 404 with code <code>model_not_found</code>.</div>
          </article>

          <article className="endpoint-card endpoint-wide">
            <div className="endpoint-head">
              <span className={`method-badge ${methodClass("POST")}`}>POST</span>
              <code className="endpoint-path">/v1/chat/completions</code>
              <span className="endpoint-tag">OpenAI-compatible</span>
            </div>
            <p className="endpoint-desc">
              Generate a chat completion, with or without streaming. If the requested model is not loaded, Light LLM loads it automatically with the optimizer's execution plan for this machine. While a model loads or generates, other requests receive 429 <code>busy</code>.
            </p>
            <div className="params-table-wrap">
              <table className="params-table">
                <thead>
                  <tr><th>Parameter</th><th>Type</th><th>Notes</th></tr>
                </thead>
                <tbody>
                  <tr><td><code>messages</code></td><td>array</td><td><strong>Required.</strong> Roles: system, developer, user, assistant. The last message must be a non-empty user message.</td></tr>
                  <tr><td><code>model</code></td><td>string</td><td>Installed model id. Optional; defaults to the loaded model, then the first installed model.</td></tr>
                  <tr><td><code>stream</code></td><td>boolean</td><td>When true, returns server-sent events with <code>chat.completion.chunk</code> objects, ending with <code>data: [DONE]</code>.</td></tr>
                  <tr><td><code>stream_options</code></td><td>object</td><td><code>{`{ "include_usage": true }`}</code> adds a final usage chunk to streams.</td></tr>
                  <tr><td><code>max_tokens</code> / <code>max_completion_tokens</code></td><td>integer</td><td>Maximum new tokens, 1–8192. Defaults to the model's planned limit. Reaching it gives <code>finish_reason: "length"</code>.</td></tr>
                  <tr><td><code>temperature</code></td><td>number</td><td>Sampling temperature. 0 is deterministic; typical range 0–1.</td></tr>
                  <tr><td><code>top_p</code>, <code>top_k</code></td><td>number / integer</td><td>Nucleus and top-K sampling. <code>topK</code> is accepted as an alias for <code>top_k</code>.</td></tr>
                  <tr><td><code>repeat_penalty</code></td><td>number</td><td>Penalty for repeated tokens, typically 1.0–1.2.</td></tr>
                  <tr><td><code>seed</code></td><td>integer</td><td>Fixes sampling randomness for repeatable runs when temperature is above 0.</td></tr>
                  <tr><td><code>n</code></td><td>integer</td><td>Only <code>1</code> is supported. Any other value returns 400 <code>unsupported_parameter</code>.</td></tr>
                  <tr><td><code>lightllm_system_prompt</code></td><td>string</td><td>Optional system prompt added by Light LLM in addition to any system messages.</td></tr>
                </tbody>
              </table>
            </div>
            <div className="endpoint-foot">
              <div>
                <strong>Response extras:</strong> non-streaming responses include <code>lightllm.time_to_first_token_ms</code>, <code>lightllm.tokens_per_second</code>, <code>lightllm.quant</code> and <code>lightllm.stop_reason</code>. Chat streams report generation errors as a final data chunk with an <code>error</code> object.
              </div>
            </div>
          </article>

          <article className="endpoint-card endpoint-wide">
            <div className="endpoint-head">
              <span className={`method-badge ${methodClass("POST")}`}>POST</span>
              <code className="endpoint-path">/v1/embeddings</code>
              <span className="endpoint-tag">OpenAI-compatible</span>
            </div>
            <p className="endpoint-desc">
              Create float embeddings for a string or an array of strings using the selected installed model. Vectors are L2-normalized to unit length, as in the OpenAI API. Embedding quality and availability depend on the model's architecture and training; general chat models produce embeddings but are not dedicated embedding models. The model is loaded automatically if needed.
            </p>
            <div className="endpoint-meta">
              Body: <code>input</code> (string or string[]) required · <code>model</code> optional · <code>encoding_format</code> only <code>"float"</code>. Returns <code>{`{ object: "list", data: [{ object: "embedding", index, embedding }], model, usage }`}</code>.
            </div>
            <div className="endpoint-example">
              <div className="endpoint-example-head">
                <span><Braces size={12} /> Example</span>
                <CopyButton text={snippets.embedCurl} />
              </div>
              <pre>{snippets.embedCurl}</pre>
            </div>
          </article>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2 className="section-title">Behavior &amp; errors</h2>
            <p className="section-sub">What to expect when you connect a client.</p>
          </div>
        </div>
        <div className="api-notes-grid">
          <div className="api-note">
            <div className="api-note-icon"><KeyRound size={16} /></div>
            <h3>Auth options</h3>
            <p>Enable <em>Require API key</em> in Settings and send <code>Authorization: Bearer &lt;key&gt;</code> or <code>x-api-key: &lt;key&gt;</code>. Wrong or missing keys get 401 <code>invalid_api_key</code>. The chat UI itself does not require the key on this machine.</p>
          </div>
          <div className="api-note">
            <div className="api-note-icon"><Info size={16} /></div>
            <h3>Error format</h3>
            <p>Errors look like <code>{`{ "error": { "message", "type", "param", "code" } }`}</code>. Common codes: <code>model_not_found</code> (404), <code>busy</code> (429), <code>invalid_messages</code> (400), <code>not_practical</code> (409), <code>invalid_api_key</code> (401).</p>
          </div>
          <div className="api-note">
            <div className="api-note-icon"><BookOpen size={16} /></div>
            <h3>One generation at a time</h3>
            <p>Light LLM runs one generation on this machine. Concurrent chat or embedding requests while a response is generating get 429 <code>busy</code>. Retry with backoff. Streaming clients that disconnect stop the generation automatically.</p>
          </div>
          <div className="api-note">
            <div className="api-note-icon"><Terminal size={16} /></div>
            <h3>Context and safety</h3>
            <p>API requests use the optimizer's safe context length for your hardware. Very long conversations may have older tokens truncated by the model's context window; set <code>max_tokens</code> and keep prompts within the plan shown on the Performance page.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
