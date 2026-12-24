import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import createBergamot from '@anylang/bergamot-wasm';

// Firefox Remote Settings, main/translations-models. Pin both the files and their
// checksums. Only model downloads leave the runner, never the text to translate.
const files = {
  // Both directions use the same SentencePiece vocabulary.
  vocab: [
    'dd8a3019-bd2f-405e-b95d-0cce7a29be2d.spm',
    '2000f182efa8ce5f69bc3f9e574666b5bc2c0af684eedd32f69d15aa9021ea85',
  ],
  enpl: {
    // 2.1
    model: [
      '640bd7ef-a977-417f-903c-00b5217cb7de.bin',
      'b0b59716bcc8f46b8dc6ab5c32a2732acaad42a5a6d9ae9b472526a1bb0d71d4',
    ],
    lex: [
      '12451e17-4901-4327-b78d-903e9ff7529d.bin',
      'd7d7b364673f633763c9f8f2e8ee9c7a184e92f4086e8b84abe870a2a8dbe5d5',
    ],
  },
  plen: {
    // 2.0
    model: [
      'dd8a7ab8-b12f-4ad4-8827-0922510df232.bin',
      '06dbab3baa3bbceab746bc6a3bba807878f38536382c03acddf59d3edf3b5d94',
    ],
    lex: [
      '9a072be8-d900-4062-a2ab-c53c8eb8e619.bin',
      'b295dfefa7022a62e105276e8c39fdfd67bffe588f4fd78583edd4e04ee0cb3b',
    ],
  },
};

// Compare several candidate translations before committing to a word sense.
const config = `beam-size: 4
normalize: 1.0
word-penalty: 0
cpu-threads: 0
gemm-precision: int8shiftAlphaAll
skip-cost: false
alignment: soft
quiet: true
quiet-translation: true
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
`;

async function download([file, sha]) {
  const url =
    'https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models/';
  const response = await fetch(url + file, { signal: globalThis.AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Model download failed (HTTP ${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== sha)
    throw new Error('Model checksum mismatch');
  return bytes;
}

export async function translateBatch(from, texts) {
  const direction = from === 'en' ? files.enpl : files.plen;
  const [model, lex, vocab, wasmBinary] = await Promise.all([
    download(direction.model),
    download(direction.lex),
    download(files.vocab),
    readFile(fileURLToPath(import.meta.resolve('@anylang/bergamot-wasm/wasm'))),
  ]);
  const mt = await createBergamot({ wasmBinary });
  function memory(bytes, alignment) {
    const data = new mt.AlignedMemory(bytes.length, alignment);
    data.getByteArrayView().set(bytes);
    return data;
  }
  const vocabs = new mt.AlignedMemoryList();
  vocabs.push_back(memory(vocab, 64));
  const translator = new mt.TranslationModel(
    config,
    memory(model, 256),
    memory(lex, 64),
    vocabs,
    null,
  );
  const service = new mt.BlockingService({ cacheSize: 0 });
  const input = new mt.VectorString();
  const options = new mt.VectorResponseOptions();
  let result;
  try {
    for (const text of texts) {
      input.push_back(text);
      // The changelog encoder supplies only its own inline tags. Bergamot aligns
      // these with the translated words while translating the surrounding sentence.
      options.push_back({ alignment: false, html: true, qualityScores: false });
    }
    result = service.translate(translator, input, options);
    return texts.map((_, i) => result.get(i).getTranslatedText());
  } finally {
    for (const item of [result, options, input, service, translator, vocabs]) item?.delete();
  }
}
