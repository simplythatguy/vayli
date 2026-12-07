#!/bin/sh
# Downloads what convert-model.py and compare-models.py need into models/ (git-ignored), checking
# the checksums the publishers list.
set -eu
cd "$(dirname "$0")"
mkdir -p models/3dspeaker
get() { [ -f "models/$1" ] || curl -sSL -o "models/$1" "$2"; echo "$3  models/$1" | shasum -a 256 -c -; }
ms=https://www.modelscope.cn/models/iic
get campplus_cn_en_common.pt "$ms/speech_campplus_sv_zh_en_16k-common_advanced/resolve/master/campplus_cn_en_common.pt" 92f29b94e6948786a26778c9e302525d185bb08c8b9f5252ed98776902840199
get campplus_cn_common.bin "$ms/speech_campplus_sv_zh-cn_16k-common/resolve/master/campplus_cn_common.bin" 3388cf5fd3493c9ac9c69851d8e7a8badcfb4f3dc631020c4961371646d5ada8
so=https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models
get 3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx "$so/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx" 53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b
get 3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx "$so/3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx" e6af4d4c444f3dab01d991bb9b7d5af98eb979e329f6c8880a19d5553561ed25
get 3dspeaker_speech_eres2net_base_200k_sv_zh-cn_16k-common.onnx "$so/3dspeaker_speech_eres2net_base_200k_sv_zh-cn_16k-common.onnx" 78d4730ad5a6dc1ed86914e2d76c796c6bfc6852f558dd1cbb9b16abd3c3f672
get 3dspeaker_speech_eres2netv2_sv_zh-cn_16k-common.onnx "$so/3dspeaker_speech_eres2netv2_sv_zh-cn_16k-common.onnx" eda0bf86422a9725a3523d5a1d3d75dedf340664e0ba65cfc1c7b2a78b6cf0b5
get wespeaker_en_voxceleb_CAM++.onnx "$so/wespeaker_en_voxceleb_CAM++.onnx" 7acd352a0372de23ce49379b02864833b7f3f501b4ea25248fc977389f08e5fc
# 3D-Speaker's CAM++ model code (Apache-2.0), for the conversion.
for f in DTDNN.py layers.py; do
  [ -f "models/3dspeaker/$f" ] || curl -sSL -o "models/3dspeaker/$f" "https://raw.githubusercontent.com/modelscope/3D-Speaker/main/speakerlab/models/campplus/$f"
done
echo "models ready"
