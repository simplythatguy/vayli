# Speaker identity resources

`resources/SpeakerEmbedding.mlmodelc`: 3D-Speaker CAM++, "zh_en common advanced" (ModelScope
`iic/speech_campplus_sv_zh_en_16k-common_advanced`, checkpoint `campplus_cn_en_common.pt`,
sha256 92f29b94…0199), by Alibaba Tongyi Lab's 3D-Speaker team, Apache License 2.0
(https://www.modelscope.cn/models/iic/speech_campplus_sv_zh_en_16k-common_advanced,
https://github.com/modelscope/3D-Speaker). Converted to Core ML (fp32) for Ting by
`tools/speaker-probe/convert-model.py`; the only change is the format and two equivalent rewrites
of the graph (segment pooling as a running sum, the front end's reshape as a flatten). Core ML output
equals the PyTorch model (cosine 1.000000 on 202 clips).

`resources/LanguageMeans.json`: the mean CAM++ embedding of English and of Mandarin speech, computed by
`tools/speaker-probe/run.sh means ascend` over 2,181 utterances of 23 speakers from ASCEND
(CAiRE/ASCEND, Hong Kong University of Science and Technology, CC BY-SA 4.0,
https://huggingface.co/datasets/CAiRE/ASCEND). Two vectors of 192 numbers; no audio or text from the
corpus is included.
