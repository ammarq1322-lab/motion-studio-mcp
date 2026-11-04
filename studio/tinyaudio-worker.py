import base64
import io
import json
import sys
import wave
from pathlib import Path

import numpy as np


runtime = Path(sys.argv[1])
sys.path.insert(0, str(runtime / 'source' / 'cpu'))
gpu_runtime = runtime / 'gpu-runtime'
gpu_adapter = gpu_runtime / 'adapter-index'
gpu_enabled = gpu_adapter.is_file()
if gpu_enabled:
    sys.path.insert(0, str(gpu_runtime))

from tinyaudio_onnx import TinyAudio


def render(model, job):
    rate = int(model.meta['audio_sample_rate'])
    samples = model.generate_audio(job['prompt'], seed=job['seed']).reshape(-1)
    if not np.isfinite(samples).all():
        raise ValueError('TinyAudio returned invalid audio.')
    if job['kind'] == 'effect':
        count = min(len(samples), round(job['seconds'] * rate))
        block = round(rate * .02)
        frames = samples[:len(samples) // block * block].reshape(-1, block)
        energy = np.mean(np.square(frames, dtype=np.float64), axis=1)
        window = np.convolve(energy, np.ones(max(1, count // block)), mode='valid')
        # Keep a little lead-in before the strongest part of a one-shot sound.
        start = max(0, int(np.argmax(window)) * block - 2 * block)
        start = min(start, len(samples) - count)
        samples = samples[start:start + count].copy()
    samples = samples - samples.mean()
    peak = float(np.max(np.abs(samples)))
    if peak < .002:
        raise ValueError('TinyAudio returned a silent clip.')
    samples = (np.clip(samples * (.78 / peak), -1, 1) * 32767).astype('<i2')
    output = io.BytesIO()
    with wave.open(output, 'wb') as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(samples.tobytes())
    return base64.b64encode(output.getvalue()).decode('ascii')


def main():
    model = None
    for line in sys.stdin:
        try:
            job = json.loads(line)
            if model is None:
                provider = 'DmlExecutionProvider' if gpu_enabled else 'CPUExecutionProvider'
                device_options = {'device_id': int(gpu_adapter.read_text().strip())} if gpu_enabled else {}
                model = TinyAudio(model_dir=runtime / 'weights', local_files_only=True, num_threads=4,
                                  ort_provider=provider, decoder_ort_provider=provider, **device_options)
            output = {'wav': render(model, job)}
        except Exception as error:
            output = {'error': str(error)[:180]}
        print(json.dumps(output), flush=True)


if __name__ == '__main__':
    main()
