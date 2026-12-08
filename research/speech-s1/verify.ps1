param(
    [Parameter(Mandatory)][string] $Root,
    [Parameter(Mandatory)][string] $Ffmpeg,
    [Parameter(Mandatory)][string] $Whisper,
    [Parameter(Mandatory)][string] $Corpus
)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path -LiteralPath $Root).Path
$Ffmpeg = (Resolve-Path -LiteralPath $Ffmpeg).Path
$Whisper = (Resolve-Path -LiteralPath $Whisper).Path
$Corpus = (Resolve-Path -LiteralPath $Corpus).Path
$fixtureRoot = (New-Item -ItemType Directory -Path (Join-Path $Root 'validation') -Force).FullName
$prototype = Join-Path $PSScriptRoot 'prototype.py'
$env:PYTHONDONTWRITEBYTECODE = '1'

function Invoke-Checked {
    param([string] $Executable, [string[]] $Arguments)
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Executable exited $LASTEXITCODE" }
}

$clips = foreach ($lang in 'zh', 'ja', 'en') {
    $destination = Join-Path $fixtureRoot "$lang.wav"
    Invoke-Checked $Ffmpeg @('-nostdin', '-v', 'error', '-y', '-i', (Join-Path $Corpus "$lang-0.wav"),
                            '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', $destination)
    $destination
}
Invoke-Checked python (@((Join-Path $PSScriptRoot 'fixtures.py'), $fixtureRoot) + $clips)

$cppModel = Join-Path $Root 'models/whisper.cpp/ggml-base-q5_1.bin'
$fasterModel = Join-Path $Root 'models/faster-whisper-base'
$vadModel = Join-Path $Root 'models/ggml-silero-v6.2.0.bin'
$placement = @{zh = '3000'; ja = '25000'; en = '61000'}
foreach ($format in @{m4a='aac'; mp3='libmp3lame'; webm='libopus'}.GetEnumerator()) {
    $audio = Join-Path $fixtureRoot "source.$($format.Key)"
    Invoke-Checked $Ffmpeg @('-nostdin', '-v', 'error', '-y', '-i', $clips[2], '-c:a', $format.Value, $audio)
    Invoke-Checked python @($prototype, 'run', 'faster', $fasterModel, $audio, "$audio.json",
                            '--ffmpeg', $Ffmpeg, '--language', 'en', '--offset-ms', '12000')
}
foreach ($engine in 'cpp', 'faster') {
    $model = if ($engine -eq 'cpp') { $cppModel } else { $fasterModel }
    foreach ($sample in 'long', 'mixed', 'silence', 'tone') {
        $language = if ($sample -in 'long', 'mixed') { 'auto' } else { 'en' }
        Invoke-Checked python @($prototype, 'run', $engine, $model, "$fixtureRoot/$sample.wav",
                                "$fixtureRoot/$sample-$engine-vad.json", '--ffmpeg', $Ffmpeg,
                                '--cpp', $Whisper, '--language', $language, '--vad', '--vad-model', $vadModel)
    }
    Invoke-Checked python @($prototype, 'run', $engine, $model, "$fixtureRoot/silence.wav",
                            "$fixtureRoot/silence-$engine-no-vad.json", '--ffmpeg', $Ffmpeg,
                            '--cpp', $Whisper, '--language', 'en')
    foreach ($lang in 'zh', 'ja', 'en') {
        Invoke-Checked python @($prototype, 'run', $engine, $model, "$fixtureRoot/$lang.wav",
                                "$fixtureRoot/segment-$engine-$lang.json", '--ffmpeg', $Ffmpeg,
                                '--cpp', $Whisper, '--language', 'auto', '--source-id', 'placed-speech',
                                '--offset-ms', $placement[$lang])
    }
}

$invalid = Join-Path $fixtureRoot 'malformed.wav'
$invalidResult = Join-Path $fixtureRoot 'malformed.json'
Set-Content -LiteralPath $invalid -Value 'malformed audio'
$originalHash = (Get-FileHash -LiteralPath $invalid).Hash
& python $prototype run cpp $cppModel $invalid $invalidResult --ffmpeg $Ffmpeg --cpp $Whisper
if ($LASTEXITCODE -ne 1 -or (Test-Path -LiteralPath $invalidResult) -or
    (Get-FileHash -LiteralPath $invalid).Hash -ne $originalHash) {
    throw 'Malformed input did not fail atomically'
}
