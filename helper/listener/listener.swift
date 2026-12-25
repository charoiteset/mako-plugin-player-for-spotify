// Listens to the sound Mako is playing, and nothing else, and says 60 times a second how it looks:
// 128 points of the wave, then 48 bands from low to high, one byte each. No sound is kept or sent anywhere.
// server.mjs opens this and reads the numbers from a local socket. It quits when the socket closes.
import Accelerate
import CoreAudio
import Foundation

@_silgen_name("responsibility_get_pid_responsible_for_pid") func owner(of pid: pid_t) -> pid_t

let WAVE = 128, BANDS = 48, SIZE = 2048
let system = AudioObjectID(kAudioObjectSystemObject)

func read<T>(_ object: AudioObjectID, _ what: AudioObjectPropertySelector, _ start: T) -> T {
    var address = AudioObjectPropertyAddress(mSelector: what, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var value = start, size = UInt32(MemoryLayout<T>.size)
    _ = withUnsafeMutablePointer(to: &value) { AudioObjectGetPropertyData(object, &address, 0, nil, &size, $0) }
    return value
}

func processes() -> [AudioObjectID] {
    var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyProcessObjectList, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr else { return [] }
    var found = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(system, &address, 0, nil, &size, &found) == noErr else { return [] }
    return found
}

/// The web pages' sound comes from a helper process of WebKit's, which macOS says belongs to Mako.
func makoSound() -> [AudioObjectID] {
    processes().filter {
        let pid = read($0, kAudioProcessPropertyPID, pid_t(0))
        var path = [CChar](repeating: 0, count: 4096)
        proc_pidpath(owner(of: pid), &path, 4096)
        return String(cString: path).hasSuffix("/mako-gui")
    }
}

final class Ring: @unchecked Sendable {
    private var samples = [Float](repeating: 0, count: SIZE), at = 0
    private let lock = NSLock()
    func add(_ buffers: UnsafePointer<AudioBufferList>) {
        let list = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: buffers))
        guard let first = list.first, let data = first.mData?.assumingMemoryBound(to: Float.self) else { return }
        let channels = max(1, Int(first.mNumberChannels))
        lock.lock()
        for i in 0 ..< Int(first.mDataByteSize) / 4 / channels {
            var sum: Float = 0
            for c in 0 ..< channels { sum += data[i * channels + c] }
            samples[at] = sum / Float(channels)
            at = (at + 1) % SIZE
        }
        lock.unlock()
    }
    func latest() -> [Float] {
        lock.lock(); defer { lock.unlock() }
        return Array(samples[at...] + samples[..<at])
    }
}

final class Tap {
    private var tap = AudioObjectID(0), device = AudioObjectID(0), call: AudioDeviceIOProcID?
    let sources: [AudioObjectID], output: AudioObjectID, rate: Double
    init?(_ sources: [AudioObjectID], into ring: Ring) {
        self.sources = sources
        output = read(system, kAudioHardwarePropertyDefaultOutputDevice, AudioObjectID(0))
        let wanted = CATapDescription(stereoMixdownOfProcesses: sources)
        wanted.isPrivate = true
        wanted.muteBehavior = .unmuted
        guard AudioHardwareCreateProcessTap(wanted, &tap) == noErr else { return nil }
        rate = read(tap, kAudioTapPropertyFormat, AudioStreamBasicDescription()).mSampleRate
        let speaker = read(output, kAudioDevicePropertyDeviceUID, "" as CFString)
        let parts: [String: Any] = [
            kAudioAggregateDeviceNameKey: "Spotify Visuals", kAudioAggregateDeviceUIDKey: UUID().uuidString,
            kAudioAggregateDeviceIsPrivateKey: true, kAudioAggregateDeviceTapAutoStartKey: true,
            kAudioAggregateDeviceMainSubDeviceKey: speaker, kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: speaker]],
            kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: wanted.uuid.uuidString, kAudioSubTapDriftCompensationKey: true]],
        ]
        guard AudioHardwareCreateAggregateDevice(parts as CFDictionary, &device) == noErr,
              AudioDeviceCreateIOProcIDWithBlock(&call, device, nil, { _, input, _, _, _ in ring.add(input) }) == noErr,
              AudioDeviceStart(device, call) == noErr else { stop(); return nil }
    }
    func stop() {
        if let call { AudioDeviceStop(device, call); AudioDeviceDestroyIOProcID(device, call) }
        if device != 0 { AudioHardwareDestroyAggregateDevice(device) }
        if tap != 0 { AudioHardwareDestroyProcessTap(tap) }
    }
}

let window = vDSP.window(ofType: Float.self, usingSequence: .hanningDenormalized, count: SIZE, isHalfWindow: false)
let fft = vDSP.FFT(log2n: 11, radix: .radix2, ofType: DSPSplitComplex.self)!

func picture(of samples: [Float], rate: Double) -> [UInt8] {
    var real = [Float](repeating: 0, count: SIZE / 2), imaginary = real, power = real
    let windowed = vDSP.multiply(samples, window)
    real.withUnsafeMutableBufferPointer { r in imaginary.withUnsafeMutableBufferPointer { i in
        var split = DSPSplitComplex(realp: r.baseAddress!, imagp: i.baseAddress!)
        windowed.withUnsafeBytes { vDSP_ctoz([DSPComplex]($0.bindMemory(to: DSPComplex.self)), 2, &split, 1, vDSP_Length(SIZE / 2)) }
        fft.forward(input: split, output: &split)
        vDSP.squareMagnitudes(split, result: &power)
    } }
    // the wave starts where it crosses zero going up, so a held note stands still
    let from = (1 ..< SIZE / 2).first { samples[$0 - 1] < 0 && samples[$0] >= 0 } ?? 0
    var bytes = (0 ..< WAVE).map { UInt8(max(0, min(255, 128 + samples[from + $0 * 6] * 127))) }
    let hz = rate / Double(SIZE)
    for band in 0 ..< BANDS { // evenly spaced to the ear, 40 Hz to 14 kHz
        let low = 40 * pow(350, Double(band) / Double(BANDS)), high = 40 * pow(350, Double(band + 1) / Double(BANDS))
        let first = min(SIZE / 2 - 1, max(1, Int(low / hz))), last = min(SIZE / 2 - 1, max(first, Int(high / hz)))
        let loudest = power[first ... last].max()! / Float(SIZE * SIZE)
        let decibels = 10 * log10(loudest + 1e-12) + Float(band) * 0.35 // highs are quieter in music, so lift them
        bytes.append(UInt8(max(0, min(255, (decibels + 70) / 60 * 255))))
    }
    return bytes
}

signal(SIGPIPE, SIG_IGN)
let line = socket(AF_UNIX, SOCK_STREAM, 0)
var place = sockaddr_un()
place.sun_family = sa_family_t(AF_UNIX)
guard CommandLine.arguments.count == 2, CommandLine.arguments[1].utf8.count < 104 else { exit(2) }
withUnsafeMutableBytes(of: &place.sun_path) { $0.copyBytes(from: CommandLine.arguments[1].utf8) }
let connected = withUnsafePointer(to: &place) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(line, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
guard connected == 0 else { exit(1) }

let ring = Ring()
var tap: Tap?
var ticks = 0
let timer = DispatchSource.makeTimerSource(queue: .main)
timer.schedule(deadline: .now(), repeating: 1.0 / 60, leeway: .milliseconds(2))
timer.setEventHandler {
    if ticks % 60 == 0 { // Mako restarted, or the headphones went in
        let sources = makoSound()
        if sources != tap?.sources ?? [] || tap.map({ $0.output != read(system, kAudioHardwarePropertyDefaultOutputDevice, AudioObjectID(0)) }) == true {
            tap?.stop()
            tap = sources.isEmpty ? nil : Tap(sources, into: ring)
        }
    }
    ticks += 1
    let bytes = picture(of: tap == nil ? [Float](repeating: 0, count: SIZE) : ring.latest(), rate: tap?.rate ?? 48000)
    if send(line, bytes, bytes.count, 0) != bytes.count { tap?.stop(); exit(0) }
}
timer.resume()
dispatchMain()
