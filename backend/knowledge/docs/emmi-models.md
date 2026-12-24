---
source: Emmi project documentation
url: https://github.com/akaza138/emmi
profile: aiml
project: Emmi
section: ai_ml_project
---
## Emmi: which models it uses
Emmi is a live handwriting recognition app built by Vishal. It uses three neural networks.
- A NumPy neural network written from scratch, with 784 inputs, 192 hidden units and 60 outputs. It recognises single drawn characters: digits, letters and math symbols. It scored 98.2% validation accuracy on generated glyphs, not real handwriting. It runs live in the browser from exported JSON weights.
- A character CNN built in PyTorch and trained on EMNIST Balanced (47 classes). No accuracy figure is given for this model.
- A notes reader: a CNN feeding a two-layer BiLSTM, trained with CTC loss on about 38,000 IAM word images. Its character error rate on IAM validation is 9.7%.

## Emmi: why a CNN + BiLSTM with CTC
The notes reader has to turn an image of a word into text of unknown length. The CNN extracts visual features, the BiLSTM reads them as a sequence in both directions, and CTC loss lets the network train on whole words without marking where each letter starts and ends.

## Emmi: how the from-scratch network was trained
The forward pass, backpropagation and optimiser were written by hand in NumPy, and the gradients were checked against numerical gradients. It trained on 31,200 synthetic glyphs and reached 98.2% validation accuracy on generated glyphs. That score is on generated glyphs, not on real handwriting.

## Emmi: photo preprocessing pipeline
For uploaded photos of notes, Emmi evens out the lighting, removes ruled lines, straightens the tilt, then splits the page into lines and words before the notes reader runs.

## Emmi: challenges, limits and lessons learned
- Real photos are not datasets. The notes reader did well on IAM but failed on a real notebook photo until Vishal added lighting correction and ruled-line removal. It still struggles with code symbols, which are not in its training data.
- Preprocessing has to match the training data exactly, or accuracy falls apart.
- PyTorch was too big for the free server, so he exported the models to ONNX and checked that the outputs matched PyTorch.
- In progress and not deployed: a formula-to-LaTeX model with a CNN encoder and a Transformer decoder.
- Planned next step: fine-tuning on his own handwriting.
