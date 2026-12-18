// Generated from the public Hugging Face API (tree listing with LFS SHA-256 hashes).
// Sources are pinned by commit-agnostic `main` paths; hashes are verified after every download.
export interface CatalogFileData { path: string; size: number; sha256: string }
export interface CatalogVariantData { quant: string; files: CatalogFileData[]; sizeBytes: number }
export interface CatalogRepoData { repo: string; variants: CatalogVariantData[] }

export const CATALOG_DATA: Record<string, CatalogRepoData> = {
  "smollm2-135m": {
    repo: "bartowski/SmolLM2-135M-Instruct-GGUF",
    variants: [
      { quant: "Q2_K", sizeBytes: 88202080, files: [
        { path: "SmolLM2-135M-Instruct-Q2_K.gguf", size: 88202080, sha256: "741ad12b64088fedc17c33aacb22e48be1972ef36a39f03666dd68bd15614fb9" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 93510496, files: [
        { path: "SmolLM2-135M-Instruct-Q3_K_M.gguf", size: 93510496, sha256: "0b431be309b25c9496463b3362d89a7156c44cdd899ee64f1390f11a059188ef" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 105454432, files: [
        { path: "SmolLM2-135M-Instruct-Q4_K_M.gguf", size: 105454432, sha256: "2e8040ceae7815abe0dcb3540b9995eaa1fa0d2ca9e797d0a635ae4433c68c2d" },
      ] },
      { quant: "Q6_K", sizeBytes: 138383200, files: [
        { path: "SmolLM2-135M-Instruct-Q6_K.gguf", size: 138383200, sha256: "012e83bc3f8ae14bdead7abdd577bdb0b8ad5a3a913ac1a843a6a3a8d7d5d8a5" },
      ] },
      { quant: "Q8_0", sizeBytes: 144811360, files: [
        { path: "SmolLM2-135M-Instruct-Q8_0.gguf", size: 144811360, sha256: "5a1395716f7913741cc51d98581b9b1228d80987a9f7d3664106742eb06bba83" },
      ] },
    ],
  },
  "qwen2.5-0.5b": {
    repo: "Qwen/Qwen2.5-0.5B-Instruct-GGUF",
    variants: [
      { quant: "Q2_K", sizeBytes: 415182688, files: [
        { path: "qwen2.5-0.5b-instruct-q2_k.gguf", size: 415182688, sha256: "9ee36184e616dfc76df4f5dd66f908dbde6979524ae36e6cefb67f532f798cb8" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 432041824, files: [
        { path: "qwen2.5-0.5b-instruct-q3_k_m.gguf", size: 432041824, sha256: "590d2479d401db206fe12a4562294d2de6211e06338a6e34fbad64b32f1469d0" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 491400032, files: [
        { path: "qwen2.5-0.5b-instruct-q4_k_m.gguf", size: 491400032, sha256: "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 522186592, files: [
        { path: "qwen2.5-0.5b-instruct-q5_k_m.gguf", size: 522186592, sha256: "041474553fcabfc2a2d67903f9d2c2e50bd92528e670da4f33b5d0ce6e59fd55" },
      ] },
      { quant: "Q6_K", sizeBytes: 650379104, files: [
        { path: "qwen2.5-0.5b-instruct-q6_k.gguf", size: 650379104, sha256: "2f82233630c349ccf6b8daccf48f9a7865713d9f08a2eadfa456cebe9b97c7f5" },
      ] },
      { quant: "Q8_0", sizeBytes: 675710816, files: [
        { path: "qwen2.5-0.5b-instruct-q8_0.gguf", size: 675710816, sha256: "ca59ca7f13d0e15a8cfa77bd17e65d24f6844b554a7b6c12e07a5f89ff76844e" },
      ] },
    ],
  },
  "qwen2.5-1.5b": {
    repo: "bartowski/Qwen2.5-1.5B-Instruct-GGUF",
    variants: [
      { quant: "IQ2_M", sizeBytes: 601054816, files: [
        { path: "Qwen2.5-1.5B-Instruct-IQ2_M.gguf", size: 601054816, sha256: "cee720c998e71ff3f02fbb3d392c7598bc0f845ae08bbb585ef2ff5fcbd45b81" },
      ] },
      { quant: "Q2_K", sizeBytes: 676304992, files: [
        { path: "Qwen2.5-1.5B-Instruct-Q2_K.gguf", size: 676304992, sha256: "a8880f0de2348db67d00519ef7f4b40326ef67012bf5f2e90bd1d47474e2355c" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 824178784, files: [
        { path: "Qwen2.5-1.5B-Instruct-Q3_K_M.gguf", size: 824178784, sha256: "7437ad04011a14fb890074cc783df4c1d537197942337353a824ff7e6115ef9b" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 986048768, files: [
        { path: "Qwen2.5-1.5B-Instruct-Q4_K_M.gguf", size: 986048768, sha256: "1adf0b11065d8ad2e8123ea110d1ec956dab4ab038eab665614adba04b6c3370" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 1125050624, files: [
        { path: "Qwen2.5-1.5B-Instruct-Q5_K_M.gguf", size: 1125050624, sha256: "cf240adc57e126e86102335f6565fb23e523b28d287c75bdb0759f064e8bb572" },
      ] },
      { quant: "Q6_K", sizeBytes: 1272740096, files: [
        { path: "Qwen2.5-1.5B-Instruct-Q6_K.gguf", size: 1272740096, sha256: "1b01b4ea4ccdd5aa6a5972790002e120a5d500a5175be571114d642a8db4d14e" },
      ] },
      { quant: "Q8_0", sizeBytes: 1646573312, files: [
        { path: "Qwen2.5-1.5B-Instruct-Q8_0.gguf", size: 1646573312, sha256: "7185d306cf45956c8c017cd0d3b05ecc6bc18b3ea8eb5c240dce40e87563db7f" },
      ] },
    ],
  },
  "qwen2.5-3b": {
    repo: "bartowski/Qwen2.5-3B-Instruct-GGUF",
    variants: [
      { quant: "IQ2_M", sizeBytes: 1140516000, files: [
        { path: "Qwen2.5-3B-Instruct-IQ2_M.gguf", size: 1140516000, sha256: "42235b631ab776d46045210266c368963b67d122ceff686160441a876c15d4a9" },
      ] },
      { quant: "Q2_K", sizeBytes: 1274756256, files: [
        { path: "Qwen2.5-3B-Instruct-Q2_K.gguf", size: 1274756256, sha256: "26c74930402314e93c3152635f719ad9c102540ad78b011be3600eb82894a8ef" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 1590475936, files: [
        { path: "Qwen2.5-3B-Instruct-Q3_K_M.gguf", size: 1590475936, sha256: "8eff4e0eb51a8148abdaa9849f14f187e5ac6cd7d795610caf996a287277c59d" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 1929903264, files: [
        { path: "Qwen2.5-3B-Instruct-Q4_K_M.gguf", size: 1929903264, sha256: "9c9f56a391a3abbd5b89d0245bf6106081bcc3173119d4229235dd9d23253f94" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 2224815264, files: [
        { path: "Qwen2.5-3B-Instruct-Q5_K_M.gguf", size: 2224815264, sha256: "e4180cbad78d8848bd10839e7fd07edd573c4a5b01148c2b3f7ce2763a2a0938" },
      ] },
      { quant: "Q6_K", sizeBytes: 2538159264, files: [
        { path: "Qwen2.5-3B-Instruct-Q6_K.gguf", size: 2538159264, sha256: "97a1b3e9dbcc2053c3a2026a823b4a169ecd4095ca5b3fcc68ec109ea4501e93" },
      ] },
      { quant: "Q8_0", sizeBytes: 3285476512, files: [
        { path: "Qwen2.5-3B-Instruct-Q8_0.gguf", size: 3285476512, sha256: "12491ec9f03aab7f0b96cdb7742695e6583d17ee129de48332d04b9cf6acd960" },
      ] },
    ],
  },
  "qwen2.5-7b": {
    repo: "bartowski/Qwen2.5-7B-Instruct-GGUF",
    variants: [
      { quant: "IQ2_M", sizeBytes: 2780342976, files: [
        { path: "Qwen2.5-7B-Instruct-IQ2_M.gguf", size: 2780342976, sha256: "1ecc8a1b8000b67a3bd73e0a1d3e0d9e63ddc31e3adfc54c52c1bb213a380900" },
      ] },
      { quant: "Q2_K", sizeBytes: 3015940800, files: [
        { path: "Qwen2.5-7B-Instruct-Q2_K.gguf", size: 3015940800, sha256: "f04eb1416242987e53ceb567620a4bf7258f094705fc6c4086b24afaf85ed26c" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 3808391872, files: [
        { path: "Qwen2.5-7B-Instruct-Q3_K_M.gguf", size: 3808391872, sha256: "6738a2d4f9b280c55b2a19a7ab27334a75d2cafc6ef82a11a075f4b5613eb736" },
      ] },
      { quant: "Q3_K_XL", sizeBytes: 4565332672, files: [
        { path: "Qwen2.5-7B-Instruct-Q3_K_XL.gguf", size: 4565332672, sha256: "d2b1d172488cab88291a5c726ad305da32352a46a83757c37eed040a3050795b" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 4683074240, files: [
        { path: "Qwen2.5-7B-Instruct-Q4_K_M.gguf", size: 4683074240, sha256: "65b8fcd92af6b4fefa935c625d1ac27ea29dcb6ee14589c55a8f115ceaaa1423" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 5444831936, files: [
        { path: "Qwen2.5-7B-Instruct-Q5_K_M.gguf", size: 5444831936, sha256: "2e998d7e181c8756c5ffc55231b9ee1cdc9d3acec4245d6e27d32bd8e738c474" },
      ] },
      { quant: "Q6_K", sizeBytes: 6254199488, files: [
        { path: "Qwen2.5-7B-Instruct-Q6_K.gguf", size: 6254199488, sha256: "489138dfed4f04cd6dea56e5a8423e4aa05a0318cce2a4a72250fe1278e97cf8" },
      ] },
      { quant: "Q8_0", sizeBytes: 8098525888, files: [
        { path: "Qwen2.5-7B-Instruct-Q8_0.gguf", size: 8098525888, sha256: "9c6a6e61664446321d9c0dd7ee28a0d03914277609e21bc0e1fce4abe780ce1b" },
      ] },
    ],
  },
  "qwen2.5-14b": {
    repo: "bartowski/Qwen2.5-14B-Instruct-GGUF",
    variants: [
      { quant: "IQ2_M", sizeBytes: 5356146816, files: [
        { path: "Qwen2.5-14B-Instruct-IQ2_M.gguf", size: 5356146816, sha256: "4f43b58c301ba3ecf60a7133ebe8fed7ab316d3c7004e5cacb298e1e5a3eba7f" },
      ] },
      { quant: "Q2_K", sizeBytes: 5770498176, files: [
        { path: "Qwen2.5-14B-Instruct-Q2_K.gguf", size: 5770498176, sha256: "df5b544a4b6f7cc0a891ce3531271e930a9b508969d27f411fedb0170f4931a2" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 7339204736, files: [
        { path: "Qwen2.5-14B-Instruct-Q3_K_M.gguf", size: 7339204736, sha256: "2f68ac3ba018f7de7641229f19adafde5e59d02bbf5651fdbcc510bb9f3facca" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 8988110976, files: [
        { path: "Qwen2.5-14B-Instruct-Q4_K_M.gguf", size: 8988110976, sha256: "e47ad95dad6ff848b431053b375adb5d39321290ea2c638682577dafca87c008" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 10508873856, files: [
        { path: "Qwen2.5-14B-Instruct-Q5_K_M.gguf", size: 10508873856, sha256: "48ad2dafedac636f62847f5338c356cd21f5cfa6b1e2c885360cb10c890b8cb2" },
      ] },
      { quant: "Q6_K", sizeBytes: 12124684416, files: [
        { path: "Qwen2.5-14B-Instruct-Q6_K.gguf", size: 12124684416, sha256: "18cd6b7d5feb00c57ff81ede8f2164ffd86be90dbee9c05bf09ded1ab179740d" },
      ] },
      { quant: "Q8_0", sizeBytes: 15701598336, files: [
        { path: "Qwen2.5-14B-Instruct-Q8_0.gguf", size: 15701598336, sha256: "23ca481b8226b2492ba8f3eb7af41e0f99d8605c16fb6dec7bc5cf6716b673cf" },
      ] },
    ],
  },
  "qwen2.5-32b": {
    repo: "bartowski/Qwen2.5-32B-Instruct-GGUF",
    variants: [
      { quant: "IQ2_XXS", sizeBytes: 9028250496, files: [
        { path: "Qwen2.5-32B-Instruct-IQ2_XXS.gguf", size: 9028250496, sha256: "48f89b4e11bb844ac98062d32bbde6dec6cc4b7aca06afdcf22b807c6c0de4dd" },
      ] },
      { quant: "IQ2_M", sizeBytes: 11264441216, files: [
        { path: "Qwen2.5-32B-Instruct-IQ2_M.gguf", size: 11264441216, sha256: "38ff614186bf6cafff3ea7fd140d54c251cb8c28b5b1ac7cb1e2c50c13b22c32" },
      ] },
      { quant: "Q2_K", sizeBytes: 12313099136, files: [
        { path: "Qwen2.5-32B-Instruct-Q2_K.gguf", size: 12313099136, sha256: "523ccba36e7ef9669b15cb504fde034630082a74c62e0224409a62044704d4e6" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 15935048576, files: [
        { path: "Qwen2.5-32B-Instruct-Q3_K_M.gguf", size: 15935048576, sha256: "c87acbeeba9fca2c92952fc94fb1691b07a0dc6b43cacf61e7f798f31414dd54" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 19851336576, files: [
        { path: "Qwen2.5-32B-Instruct-Q4_K_M.gguf", size: 19851336576, sha256: "2e5f6daea180dbc59f65a40641e94d3973b5dbaa32b3c0acf54647fa874e519e" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 23262157696, files: [
        { path: "Qwen2.5-32B-Instruct-Q5_K_M.gguf", size: 23262157696, sha256: "371c9d50b4c2db96c7b6695b81a23c03c10a0ee780a8c3fe9193aac148febdaf" },
      ] },
      { quant: "Q6_K", sizeBytes: 26886155136, files: [
        { path: "Qwen2.5-32B-Instruct-Q6_K.gguf", size: 26886155136, sha256: "3393e05b12396e0e6c786f5fb99837eb77ef9eb0b30d940e30d94c2f5506054a" },
      ] },
      { quant: "Q8_0", sizeBytes: 34820885376, files: [
        { path: "Qwen2.5-32B-Instruct-Q8_0.gguf", size: 34820885376, sha256: "fc5103335689b33d576ebe8bf50b35a5e04ca6f7cf0753c2f2df1079dabbb78f" },
      ] },
    ],
  },
  "qwen2.5-72b": {
    repo: "bartowski/Qwen2.5-72B-Instruct-GGUF",
    variants: [
      { quant: "IQ1_M", sizeBytes: 23740212896, files: [
        { path: "Qwen2.5-72B-Instruct-IQ1_M.gguf", size: 23740212896, sha256: "b326e13fe45767e123d5c15d903a63785fb9b7f1f3abe02fd41425c6264aef0c" },
      ] },
      { quant: "IQ2_XXS", sizeBytes: 25490024096, files: [
        { path: "Qwen2.5-72B-Instruct-IQ2_XXS.gguf", size: 25490024096, sha256: "5d8386e3a446ca0af914ff08adcc77f3e8b21456ca9c6a14de82de756a3c363f" },
      ] },
      { quant: "IQ2_M", sizeBytes: 29338986144, files: [
        { path: "Qwen2.5-72B-Instruct-IQ2_M.gguf", size: 29338986144, sha256: "ccff8e66aa1ec83c3ad30c0a358135b969f73de184bd57c3f03f811544e86bfe" },
      ] },
      { quant: "Q2_K", sizeBytes: 29811762848, files: [
        { path: "Qwen2.5-72B-Instruct-Q2_K.gguf", size: 29811762848, sha256: "33c45709dc2638426f1b86abc71a4dc4ecf6aae94fea583308b38459d99fee71" },
      ] },
      { quant: "Q2_K_L", sizeBytes: 31028274848, files: [
        { path: "Qwen2.5-72B-Instruct-Q2_K_L.gguf", size: 31028274848, sha256: "dc570dd5a1b3174ce4a706a40db68b4753b421ff96ba249303ea8da0731d1726" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 37698725536, files: [
        { path: "Qwen2.5-72B-Instruct-Q3_K_M.gguf", size: 37698725536, sha256: "52c15684755c9b5254ba11ff79c541134657d17592c6e1c302519ab1e36299c2" },
      ] },
      { quant: "Q3_K_XL", sizeBytes: 40595220128, files: [
        { path: "Qwen2.5-72B-Instruct-Q3_K_XL.gguf", size: 40595220128, sha256: "83e29c60b094fecee62ff5b07ab780f57d8b98cbe543b197630714413708e001" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 47415715488, files: [
        { path: "Qwen2.5-72B-Instruct-Q4_K_M.gguf", size: 47415715488, sha256: "e4c8fad16946be8cf0bbf67eb8f4e18fc7415a5a6d2854b4cda453edb4082545" },
      ] },
    ],
  },
  "phi-3.5-mini": {
    repo: "bartowski/Phi-3.5-mini-instruct-GGUF",
    variants: [
      { quant: "IQ2_M", sizeBytes: 1316395296, files: [
        { path: "Phi-3.5-mini-instruct-IQ2_M.gguf", size: 1316395296, sha256: "23ea25b8d81a180f3bdbdf68d813015005cdaf84149f2f774dac353127457494" },
      ] },
      { quant: "Q2_K", sizeBytes: 1416204576, files: [
        { path: "Phi-3.5-mini-instruct-Q2_K.gguf", size: 1416204576, sha256: "7425cb5fec0d2673151c95d1418f5e11bdf102edd0d8b22986d17210adb05bbd" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 1955477280, files: [
        { path: "Phi-3.5-mini-instruct-Q3_K_M.gguf", size: 1955477280, sha256: "5e005a663fc15ee51c9aea089fbd63a557458b020ee799e369d17da273a8b855" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 2393232672, files: [
        { path: "Phi-3.5-mini-instruct-Q4_K_M.gguf", size: 2393232672, sha256: "e4165e3a71af97f1b4820da61079826d8752a2088e313af0c7d346796c38eff5" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 2815276320, files: [
        { path: "Phi-3.5-mini-instruct-Q5_K_M.gguf", size: 2815276320, sha256: "3fb19cc624c455ed4b513ce5d698585e4ccdbaeb151138bdac25eec82b2c20dc" },
      ] },
      { quant: "Q6_K", sizeBytes: 3135853344, files: [
        { path: "Phi-3.5-mini-instruct-Q6_K.gguf", size: 3135853344, sha256: "cc4f0d756eb82447035314dbd247809a564189c20583e1d6fb926f9b6e1eb890" },
      ] },
      { quant: "Q8_0", sizeBytes: 4061222688, files: [
        { path: "Phi-3.5-mini-instruct-Q8_0.gguf", size: 4061222688, sha256: "76fbf02f6fe92af57dbd818409bc8a0240026f1f3609bb405c3be94c973fb823" },
      ] },
    ],
  },
  "mistral-7b": {
    repo: "bartowski/Mistral-7B-Instruct-v0.3-GGUF",
    variants: [
      { quant: "IQ1_S", sizeBytes: 1615319264, files: [
        { path: "Mistral-7B-Instruct-v0.3-IQ1_S.gguf", size: 1615319264, sha256: "638ca17a98a00935d1ebb570910d4729e52925902c662416b949c8757c4fa198" },
      ] },
      { quant: "IQ1_M", sizeBytes: 1757663456, files: [
        { path: "Mistral-7B-Instruct-v0.3-IQ1_M.gguf", size: 1757663456, sha256: "554d3089591e9bb89f6d8861d70021c7ee54fd68b82c6b65cd416a477dde6af6" },
      ] },
      { quant: "IQ2_XXS", sizeBytes: 1994903776, files: [
        { path: "Mistral-7B-Instruct-v0.3-IQ2_XXS.gguf", size: 1994903776, sha256: "5d993ed907dfdfe24e24d4f081a7b999c45498ecce39902983115d0d09d013db" },
      ] },
      { quant: "IQ2_M", sizeBytes: 2504249568, files: [
        { path: "Mistral-7B-Instruct-v0.3-IQ2_M.gguf", size: 2504249568, sha256: "b54e1139f0940dd0d59369389064488bc9663bfcd985e7c6e6d74da2ad2b4654" },
      ] },
      { quant: "Q2_K", sizeBytes: 2722877664, files: [
        { path: "Mistral-7B-Instruct-v0.3-Q2_K.gguf", size: 2722877664, sha256: "6696020e424ccf3bc4ab6ac2bc639220f3d09ad6a225d5c3e16033a1ff9a4885" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 3522941152, files: [
        { path: "Mistral-7B-Instruct-v0.3-Q3_K_M.gguf", size: 3522941152, sha256: "145b11df092f04bbecb9fd99e83d1f3d8a6d1e53805682bfba1fe314f306e1d5" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 4372812000, files: [
        { path: "Mistral-7B-Instruct-v0.3-Q4_K_M.gguf", size: 4372812000, sha256: "1270d22c0fbb3d092fb725d4d96c457b7b687a5f5a715abe1e818da303e562b6" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 5136175328, files: [
        { path: "Mistral-7B-Instruct-v0.3-Q5_K_M.gguf", size: 5136175328, sha256: "0374072546aaf1257d1e34610edb11b691730d8ef7d44b5629693a2dd8e8d472" },
      ] },
      { quant: "Q8_0", sizeBytes: 7702565088, files: [
        { path: "Mistral-7B-Instruct-v0.3-Q8_0.gguf", size: 7702565088, sha256: "404857e776114baada71a08ebd3bba79d721ec7fca99705e7e7b892ae8bc583f" },
      ] },
    ],
  },
  "qwen3-0.6b": {
    repo: "unsloth/Qwen3-0.6B-GGUF",
    variants: [
      { quant: "UD-IQ2_XXS", sizeBytes: 234074816, files: [
        { path: "Qwen3-0.6B-UD-IQ2_XXS.gguf", size: 234074816, sha256: "55e0d0b88ae021edf15d2f0cec5ab2c47552b6a5f388dfab869f1e67240263c3" },
      ] },
      { quant: "UD-IQ1_M", sizeBytes: 220754624, files: [
        { path: "Qwen3-0.6B-UD-IQ1_M.gguf", size: 220754624, sha256: "7b3e7f1ba1b743d9f97c4c8fe926cf92b0ac1902cb4a99309fe58b3bdd30d33b" },
      ] },
      { quant: "UD-IQ1_S", sizeBytes: 214643392, files: [
        { path: "Qwen3-0.6B-UD-IQ1_S.gguf", size: 214643392, sha256: "fcb165efedaee2cfbdefe02bd3bbf22c80cfdb728915fbbe54fa809a8556710a" },
      ] },
      { quant: "Q2_K", sizeBytes: 296238784, files: [
        { path: "Qwen3-0.6B-Q2_K.gguf", size: 296238784, sha256: "26d035ea15c4a2853e8d20ffc56a76f6164e17dbb6c9e532c5766700c404519d" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 347127488, files: [
        { path: "Qwen3-0.6B-Q3_K_M.gguf", size: 347127488, sha256: "30bb9f9222cf58c076277879881a24e7127a10be32076d76d8c70f8defc01f5d" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 396705472, files: [
        { path: "Qwen3-0.6B-Q4_K_M.gguf", size: 396705472, sha256: "ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a" },
      ] },
      { quant: "Q8_0", sizeBytes: 639447744, files: [
        { path: "Qwen3-0.6B-Q8_0.gguf", size: 639447744, sha256: "e150ed544dfe6016930c026a93913a5e3184181ebfe6ab2223ae01dd0491784c" },
      ] },
    ],
  },
  "qwen3-8b": {
    repo: "unsloth/Qwen3-8B-GGUF",
    variants: [
      { quant: "UD-IQ1_S", sizeBytes: 2275379008, files: [
        { path: "Qwen3-8B-UD-IQ1_S.gguf", size: 2275379008, sha256: "210ada67841bb71977b869095daf9ca70e93592eec9857144f7821ce0fce6f5d" },
      ] },
      { quant: "UD-IQ1_M", sizeBytes: 2396489536, files: [
        { path: "Qwen3-8B-UD-IQ1_M.gguf", size: 2396489536, sha256: "04d2d05a45283155fabfaa410731dcf20c90fd3c182b1fda5a1ad6abb034cbe6" },
      ] },
      { quant: "UD-IQ2_XXS", sizeBytes: 2605221696, files: [
        { path: "Qwen3-8B-UD-IQ2_XXS.gguf", size: 2605221696, sha256: "b22bc929d9d093bf7a4f3b4086873a02f7dc4731d135a215429c60d27ce27a89" },
      ] },
      { quant: "UD-IQ2_M", sizeBytes: 3110897472, files: [
        { path: "Qwen3-8B-UD-IQ2_M.gguf", size: 3110897472, sha256: "1dfd67f311a5a82f57ecc1763b54884066ccf1727c45cbe1a619f85ac96368b2" },
      ] },
      { quant: "UD-Q2_K_XL", sizeBytes: 3501975360, files: [
        { path: "Qwen3-8B-UD-Q2_K_XL.gguf", size: 3501975360, sha256: "e1b3da4b0b69ece74bc46cbcc4e43177b16366508864230f49b226b800168b0c" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 4124161856, files: [
        { path: "Qwen3-8B-Q3_K_M.gguf", size: 4124161856, sha256: "4924cf38a3b3c4b27ead5ccb93e27027f9418738506ac50a24a70dfe8581a007" },
      ] },
      { quant: "UD-Q3_K_XL", sizeBytes: 4307052352, files: [
        { path: "Qwen3-8B-UD-Q3_K_XL.gguf", size: 4307052352, sha256: "2d8549afad63087f6a78af667aff4834e71fba597830c8806b4edbf5af463e79" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 5027784512, files: [
        { path: "Qwen3-8B-Q4_K_M.gguf", size: 5027784512, sha256: "120307ba529eb2439d6c430d94104dabd578497bc7bfe7e322b5d9933b449bd4" },
      ] },
      { quant: "UD-Q4_K_XL", sizeBytes: 5135722304, files: [
        { path: "Qwen3-8B-UD-Q4_K_XL.gguf", size: 5135722304, sha256: "34a514d08f7449cb4a694a707aaa2eedccb7bb68290121bf5e5a569b2abe71c3" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 5851113280, files: [
        { path: "Qwen3-8B-Q5_K_M.gguf", size: 5851113280, sha256: "159c694b93271e4edc1dc2a305b10cf981032c8f3035a7da00973312f0331504" },
      ] },
      { quant: "Q6_K", sizeBytes: 6725900096, files: [
        { path: "Qwen3-8B-Q6_K.gguf", size: 6725900096, sha256: "0eaec718fdeab0f429dfa0ec481c090388811f5e63785ddb582292f4ef3c3827" },
      ] },
      { quant: "Q8_0", sizeBytes: 8709519168, files: [
        { path: "Qwen3-8B-Q8_0.gguf", size: 8709519168, sha256: "0cfbf745760f07a76ddeb358dd025a27f2e11d1ca9c9a4169a373d52990fe86e" },
      ] },
    ],
  },
  "qwen3-32b": {
    repo: "unsloth/Qwen3-32B-GGUF",
    variants: [
      { quant: "UD-IQ1_S", sizeBytes: 7738884768, files: [
        { path: "Qwen3-32B-UD-IQ1_S.gguf", size: 7738884768, sha256: "f56466009e871000ba6b589dede83d5dfd6d5bfc7c1f7b879122514369223468" },
      ] },
      { quant: "UD-IQ1_M", sizeBytes: 8302084768, files: [
        { path: "Qwen3-32B-UD-IQ1_M.gguf", size: 8302084768, sha256: "95efb4942023d98a0b9eae9c0f73340071bd07d81ca228d19dd995a6b03aa188" },
      ] },
      { quant: "UD-IQ2_XXS", sizeBytes: 9277096608, files: [
        { path: "Qwen3-32B-UD-IQ2_XXS.gguf", size: 9277096608, sha256: "cd88ad3379043617fe7028b808ac67b01c9dda29d34d173de958dd467bda1e75" },
      ] },
      { quant: "UD-IQ2_M", sizeBytes: 11553366688, files: [
        { path: "Qwen3-32B-UD-IQ2_M.gguf", size: 11553366688, sha256: "6d78bba94fa70f54d8e2c85ee1648ca41e49bffbdcda2abd63f0a16714578377" },
      ] },
      { quant: "UD-Q2_K_XL", sizeBytes: 12797352608, files: [
        { path: "Qwen3-32B-UD-Q2_K_XL.gguf", size: 12797352608, sha256: "b15da97c6f14ab076e858a3e493c708926bb9369212639bfd5f1383614616047" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 15971778208, files: [
        { path: "Qwen3-32B-Q3_K_M.gguf", size: 15971778208, sha256: "e0292684341bdb66d800f77985769d46af96089645ca3a05f1c71a7cd77d030b" },
      ] },
      { quant: "UD-Q3_K_XL", sizeBytes: 16403102368, files: [
        { path: "Qwen3-32B-UD-Q3_K_XL.gguf", size: 16403102368, sha256: "cbfdb9471aaab2ed4beeb7419528137a00c5a4aec0519faeb95dcd41886622b8" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 19762150048, files: [
        { path: "Qwen3-32B-Q4_K_M.gguf", size: 19762150048, sha256: "8df67573b2c23484e02ec7af295e39bed7ee774f3771d5fda2978265b59370e7" },
      ] },
      { quant: "UD-Q4_K_XL", sizeBytes: 20021713568, files: [
        { path: "Qwen3-32B-UD-Q4_K_XL.gguf", size: 20021713568, sha256: "744e6b933517e18af3c2a9885bbfee2c7b6f6a4e2d7be348551e0180aaeceac4" },
      ] },
      { quant: "Q5_K_M", sizeBytes: 23214832288, files: [
        { path: "Qwen3-32B-Q5_K_M.gguf", size: 23214832288, sha256: "bc96ba6bc5ed7d78540d2ca7fe66234c71b821480496c6ac8d12d8c406429446" },
      ] },
      { quant: "Q6_K", sizeBytes: 26883307168, files: [
        { path: "Qwen3-32B-Q6_K.gguf", size: 26883307168, sha256: "47eb3b57d774b7c4f730d3ca1d63c987e03a4c19c925145b777fdd530da4c447" },
      ] },
      { quant: "Q8_0", sizeBytes: 34817719968, files: [
        { path: "Qwen3-32B-Q8_0.gguf", size: 34817719968, sha256: "893a858c12e891a53219e59dab3238de0db61567e2fbd0487d2c6348572d78ff" },
      ] },
    ],
  },
  "qwen3-235b": {
    repo: "unsloth/Qwen3-235B-A22B-GGUF",
    variants: [
      { quant: "Q2_K", sizeBytes: 85691002112, files: [
        { path: "Q2_K/Qwen3-235B-A22B-Q2_K-00001-of-00002.gguf", size: 49906752544, sha256: "06507d563a4bbbb5704c9ee84151d621bbcb52c88e2246959d6c2d04f08f76a2" },
        { path: "Q2_K/Qwen3-235B-A22B-Q2_K-00002-of-00002.gguf", size: 35784249568, sha256: "fd2ce2d857b731bf598e1a207e7df6dc0c9d84e4970ee6f0857fb1700d4ab858" },
      ] },
      { quant: "UD-Q2_K_XL", sizeBytes: 88014818560, files: [
        { path: "UD-Q2_K_XL/Qwen3-235B-A22B-UD-Q2_K_XL-00001-of-00002.gguf", size: 49841583328, sha256: "87e40d68e84690074c728b2a205f448e69362848fb8f6f9acfd990eab81382c0" },
        { path: "UD-Q2_K_XL/Qwen3-235B-A22B-UD-Q2_K_XL-00002-of-00002.gguf", size: 38173235232, sha256: "b3e477f1df9677f500c8dc9662edcb4acec05ccc6a04bb8b1863b9f5d2ecf6f9" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 112447380832, files: [
        { path: "Q3_K_M/Qwen3-235B-A22B-Q3_K_M-00001-of-00003.gguf", size: 49807634784, sha256: "d24ecda8ba19d51319712a1bbd28818ee23d4059c41072f38d2a95dc0f8fcd8e" },
        { path: "Q3_K_M/Qwen3-235B-A22B-Q3_K_M-00002-of-00003.gguf", size: 49667089568, sha256: "679727e1c7551a0dc344962353f7bd0b9c0bc1d3e296372dace689d45c916cdd" },
        { path: "Q3_K_M/Qwen3-235B-A22B-Q3_K_M-00003-of-00003.gguf", size: 12972656480, sha256: "5c2a0245dae4bf61a3499ae98d0d0de7b7c6fa93b4427c71a23dee878675bd13" },
      ] },
      { quant: "UD-Q3_K_XL", sizeBytes: 103720914304, files: [
        { path: "UD-Q3_K_XL/Qwen3-235B-A22B-UD-Q3_K_XL-00001-of-00003.gguf", size: 49966873920, sha256: "22650dab2363949c1b620b89e4896d3840d1d9365ca190af74ab92800d45a97f" },
        { path: "UD-Q3_K_XL/Qwen3-235B-A22B-UD-Q3_K_XL-00002-of-00003.gguf", size: 49935284896, sha256: "d4adbe8c470179362108f13bb85e974ec24c03a4c02f1e3d58f8f743ba5f0576" },
        { path: "UD-Q3_K_XL/Qwen3-235B-A22B-UD-Q3_K_XL-00003-of-00003.gguf", size: 3818755488, sha256: "bd209fa4a28f478ddc2ce7b30d7413e607d291282923cea118c14e159ca2ea3a" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 142154075488, files: [
        { path: "Q4_K_M/Qwen3-235B-A22B-Q4_K_M-00001-of-00003.gguf", size: 49944699648, sha256: "a8bc43ded2ef4868ea31302ddbfa8cd45dbbeecb476f4372337f41fe51b8a1cb" },
        { path: "Q4_K_M/Qwen3-235B-A22B-Q4_K_M-00002-of-00003.gguf", size: 49930349824, sha256: "a1131375023518eb494c951708e79a3a82405e96ddc093c44994a96d0f001927" },
        { path: "Q4_K_M/Qwen3-235B-A22B-Q4_K_M-00003-of-00003.gguf", size: 42279026016, sha256: "5d33367138d337305f8f12395f3f2ed850afa0935e98cfcf4d7247143599c500" },
      ] },
      { quant: "UD-Q4_K_XL", sizeBytes: 134123851136, files: [
        { path: "UD-Q4_K_XL/Qwen3-235B-A22B-UD-Q4_K_XL-00001-of-00003.gguf", size: 49875808704, sha256: "2f2717c62998244f2564a8dd5e7beb637671bbd3ccfafcac0658fd437c382737" },
        { path: "UD-Q4_K_XL/Qwen3-235B-A22B-UD-Q4_K_XL-00002-of-00003.gguf", size: 49586813408, sha256: "efe5581659d860840dffa7f7931b8dd8aae7a133d696f429788eb4b33d6f4ebd" },
        { path: "UD-Q4_K_XL/Qwen3-235B-A22B-UD-Q4_K_XL-00003-of-00003.gguf", size: 34661229024, sha256: "461244de85149f4ec38540096043592176c1bca91297faf0c4b57814a42b1a54" },
      ] },
    ],
  },
  "deepseek-r1": {
    repo: "unsloth/DeepSeek-R1-GGUF",
    variants: [
      { quant: "UD-IQ1_S", sizeBytes: 140231438464, files: [
        { path: "DeepSeek-R1-UD-IQ1_S/DeepSeek-R1-UD-IQ1_S-00001-of-00003.gguf", size: 49349193664, sha256: "f8a206f03ea08c1cfaab8695c7fb86a72dc1620886093b5860ae550ade9033ef" },
        { path: "DeepSeek-R1-UD-IQ1_S/DeepSeek-R1-UD-IQ1_S-00002-of-00003.gguf", size: 49397904416, sha256: "775400c9fcf92862fca7af205669bdb84fa9c91f0f747fb2e573027077103fbf" },
        { path: "DeepSeek-R1-UD-IQ1_S/DeepSeek-R1-UD-IQ1_S-00003-of-00003.gguf", size: 41484340384, sha256: "3ec50e4d2ae64f78eb74dad4d40684c4970d37acfe25adf635a20ff6ec435fb6" },
      ] },
      { quant: "UD-IQ1_M", sizeBytes: 168916283648, files: [
        { path: "DeepSeek-R1-UD-IQ1_M/DeepSeek-R1-UD-IQ1_M-00001-of-00004.gguf", size: 49268018272, sha256: "0d48c40de3bf58e9947d92864a3704d3bc00cfad9dbb8c0a050f2363544a2d8b" },
        { path: "DeepSeek-R1-UD-IQ1_M/DeepSeek-R1-UD-IQ1_M-00002-of-00004.gguf", size: 49719024544, sha256: "897eeca22e71fe92a117085c8ab6b4a134cb879472bf6d93b56f8497d52ac0f7" },
        { path: "DeepSeek-R1-UD-IQ1_M/DeepSeek-R1-UD-IQ1_M-00003-of-00004.gguf", size: 49986597792, sha256: "d6460573757fb65aedd9bd7b02b5fa5ab6815c8797a086fb8b6ef8846d5a0719" },
        { path: "DeepSeek-R1-UD-IQ1_M/DeepSeek-R1-UD-IQ1_M-00004-of-00004.gguf", size: 19942643040, sha256: "c8d519ea81edf22a7979f078a34fb07728c9e6a82244b9fa03b400d60cb08053" },
      ] },
      { quant: "UD-IQ2_XXS", sizeBytes: 196162482432, files: [
        { path: "DeepSeek-R1-UD-IQ2_XXS/DeepSeek-R1-UD-IQ2_XXS-00001-of-00004.gguf", size: 49052228416, sha256: "089bad3cbe27056cbcd39c5f6f32f0fee40ce8a24462ef3e5363bd7d85b0779a" },
        { path: "DeepSeek-R1-UD-IQ2_XXS/DeepSeek-R1-UD-IQ2_XXS-00002-of-00004.gguf", size: 49817480832, sha256: "ea1f482a3bde4e8303b52a689b2f7fa0bcfd6bdf311be7704dff6b824b03a5ed" },
        { path: "DeepSeek-R1-UD-IQ2_XXS/DeepSeek-R1-UD-IQ2_XXS-00003-of-00004.gguf", size: 49817480832, sha256: "b29c7a6a9d2f2f8826834d48cf62f3e2e67c2356fc261d6262827248fc00aa64" },
        { path: "DeepSeek-R1-UD-IQ2_XXS/DeepSeek-R1-UD-IQ2_XXS-00004-of-00004.gguf", size: 47475292352, sha256: "b7a7668399d5a297e08d2c85dc1d0355ebf6e64dc2fe66285f2ae51ea29db564" },
      ] },
      { quant: "UD-Q2_K_XL", sizeBytes: 226601595040, files: [
        { path: "DeepSeek-R1-UD-Q2_K_XL/DeepSeek-R1-UD-Q2_K_XL-00001-of-00005.gguf", size: 49797296736, sha256: "311b7e2b72da29daffbac5e5f5df9353b1b3be9879d22d1dc498ece99529cfe5" },
        { path: "DeepSeek-R1-UD-Q2_K_XL/DeepSeek-R1-UD-Q2_K_XL-00002-of-00005.gguf", size: 49997709824, sha256: "6b1b63ef53a397cb6ace27961165c1cfb82051b1ba42ade07405642ed096355d" },
        { path: "DeepSeek-R1-UD-Q2_K_XL/DeepSeek-R1-UD-Q2_K_XL-00003-of-00005.gguf", size: 49997709824, sha256: "26dc583b72212bd0c0c0a646e78bb0863abef173de26cef5d38c2b051e3aaec6" },
        { path: "DeepSeek-R1-UD-Q2_K_XL/DeepSeek-R1-UD-Q2_K_XL-00004-of-00005.gguf", size: 49997709824, sha256: "25427bd9a557f820cde553cfc5f6c911b6109322bd3dfa555ecbc0f0ad55c2f1" },
        { path: "DeepSeek-R1-UD-Q2_K_XL/DeepSeek-R1-UD-Q2_K_XL-00005-of-00005.gguf", size: 26811168832, sha256: "9983ab89fe131158b39704b61f07215ed7c9f847ae9e97225d6a9e74692f70d2" },
      ] },
      { quant: "Q2_K", sizeBytes: 244028343936, files: [
        { path: "DeepSeek-R1-Q2_K/DeepSeek-R1-Q2_K-00001-of-00005.gguf", size: 49369575104, sha256: "b5719d83f2382a46e0daeac89bb30077ac04cca1800c3d2e64541bac9e1540c9" },
        { path: "DeepSeek-R1-Q2_K/DeepSeek-R1-Q2_K-00002-of-00005.gguf", size: 48511628064, sha256: "35b6169f480fcaf1ddcc0fba88ed4b6ca9753252f768238865b47e3e62f8e96e" },
        { path: "DeepSeek-R1-Q2_K/DeepSeek-R1-Q2_K-00003-of-00005.gguf", size: 48821440768, sha256: "790e281e676e4b0a07ff03c2cb0ecc0949c843bd22c5cae3ae4dbf46606a2053" },
        { path: "DeepSeek-R1-Q2_K/DeepSeek-R1-Q2_K-00004-of-00005.gguf", size: 48887431840, sha256: "0e774ccf787cdebf256c9796ff46ed9b8240bede2c91b5aa0ecc85a73b06ce8b" },
        { path: "DeepSeek-R1-Q2_K/DeepSeek-R1-Q2_K-00005-of-00005.gguf", size: 48438268160, sha256: "129bb508d9c9f171ec00c850dd67bf9797c4637ced530546c8b526ce667d9771" },
      ] },
      { quant: "Q3_K_M", sizeBytes: 319198395744, files: [
        { path: "DeepSeek-R1-Q3_K_M/DeepSeek-R1-Q3_K_M-00001-of-00007.gguf", size: 49654170336, sha256: "566450eed98d0c0e5e9797d9dc6aab7a4c1dde0172a4e709b37db1ff3ed60d26" },
        { path: "DeepSeek-R1-Q3_K_M/DeepSeek-R1-Q3_K_M-00002-of-00007.gguf", size: 49210367200, sha256: "be0267794ad31155506ed2ea03cc69de1b492840bb7f11cdb3a79ce60ddfbfbc" },
        { path: "DeepSeek-R1-Q3_K_M/DeepSeek-R1-Q3_K_M-00003-of-00007.gguf", size: 49210367200, sha256: "c47965e2c75ce280f205e0b02b5ce23d87cdde15180a5d515a4ba4af52b395b9" },
        { path: "DeepSeek-R1-Q3_K_M/DeepSeek-R1-Q3_K_M-00004-of-00007.gguf", size: 49210367200, sha256: "01bf109ce3063e8a09d1159e35b6e69809cc9181b333acbb7c29c8b9fa23ca76" },
        { path: "DeepSeek-R1-Q3_K_M/DeepSeek-R1-Q3_K_M-00005-of-00007.gguf", size: 49210367200, sha256: "753e4dad98a94f5ce7911c9d2b239cdd84dcef6632a827e90c84c7f56de176a4" },
        { path: "DeepSeek-R1-Q3_K_M/DeepSeek-R1-Q3_K_M-00006-of-00007.gguf", size: 49210367200, sha256: "590eae0dbef97e03dfe1e838835b562e005aac33d30e414769161e05d4d17c19" },
        { path: "DeepSeek-R1-Q3_K_M/DeepSeek-R1-Q3_K_M-00007-of-00007.gguf", size: 23492389408, sha256: "e03b23d7132784f2df2b6cc9f24e97e70709683ba483e980961c44d4682172d1" },
      ] },
      { quant: "Q4_K_M", sizeBytes: 404430187616, files: [
        { path: "DeepSeek-R1-Q4_K_M/DeepSeek-R1-Q4_K_M-00001-of-00009.gguf", size: 48339779936, sha256: "d111d9e28b4035e6781906b6451b7866737b4a4ee734baa1575c55d8aa1b4200" },
        { path: "DeepSeek-R1-Q4_K_M/DeepSeek-R1-Q4_K_M-00002-of-00009.gguf", size: 49429396320, sha256: "bc15645dcad23f664f5186a261752cf360af289da0e5701d47330763a8a30ef5" },
        { path: "DeepSeek-R1-Q4_K_M/DeepSeek-R1-Q4_K_M-00003-of-00009.gguf", size: 49527312640, sha256: "5153167c9e62ca5e8c14e804506dd8a1020cc824e88166ae50f4d2cdad039399" },
        { path: "DeepSeek-R1-Q4_K_M/DeepSeek-R1-Q4_K_M-00004-of-00009.gguf", size: 48272509536, sha256: "26e3849c55a2d51e2bdaca9b9fc18b3a07f27513454c3eef9b3f95050d3a2878" },
        { path: "DeepSeek-R1-Q4_K_M/DeepSeek-R1-Q4_K_M-00005-of-00009.gguf", size: 49422027488, sha256: "b0c741ab4e2960b574e4735a1e847a159e3371213d5be2b189d1d2ffd6388298" },
        { path: "DeepSeek-R1-Q4_K_M/DeepSeek-R1-Q4_K_M-00006-of-00009.gguf", size: 48272509536, sha256: "e081b8ee5458c37dc891d1b0a93d9b7f4c14285a52feb1083a75c489a06a8e00" },
        { path: "DeepSeek-R1-Q4_K_M/DeepSeek-R1-Q4_K_M-00007-of-00009.gguf", size: 49429396320, sha256: "e4673ab73c3b3b6dbc971c511ee63b9daf03cb9aa173817616eb60c824f3434b" },
        { path: "DeepSeek-R1-Q4_K_M/DeepSeek-R1-Q4_K_M-00008-of-00009.gguf", size: 46938773696, sha256: "b960c2e008db2cdda42e163bda1187ca9516c6248fa14d71671a9c4993c7e401" },
        { path: "DeepSeek-R1-Q4_K_M/DeepSeek-R1-Q4_K_M-00009-of-00009.gguf", size: 14798482144, sha256: "a2cedd446437830456b9378410560f2bf7f1041cab6a929b14330c1112706d47" },
      ] },
    ],
  },
};
