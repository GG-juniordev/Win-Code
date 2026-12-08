# Runs inside LLDB and samples the call stacks of a running program.
# The program is stopped for about a millisecond per sample, some 60 times a second.
import json
import os
import time

import lldb

WAITING = ('NtWait', 'ZwWait', 'NtDelay', 'ZwDelay', 'NtRemoveIo', 'NtReadFile', 'ZwReadFile', 'NtUserGetMessage', 'NtUserMsgWait', 'NtDeviceIoControl', 'NtAlpcSendWait', 'NtSignalAndWait')
ENDED = (lldb.eStateExited, lldb.eStateCrashed, lldb.eStateDetached, lldb.eStateInvalid)


def settle(process, wanted, timeout=5):
    end = time.time() + timeout
    while process.GetState() != wanted and time.time() < end:
        time.sleep(0.01)


def wait(listener, wanted, timeout=5):
    """Waits for a state change. Events arrive at once, while sleeping takes at least 15 ms on Windows."""
    event = lldb.SBEvent()
    end = time.time() + timeout
    while time.time() < end:
        if listener.WaitForEvent(1, event) and lldb.SBProcess.EventIsProcessEvent(event):
            state = lldb.SBProcess.GetStateFromEvent(event)
            if state == wanted or state in ENDED:
                return state
    return lldb.eStateInvalid


def record(debugger, pid, seconds, out, stop):
    debugger.SetAsync(True)
    root = {'name': '', 'weight': 0, 'children': {}}
    result = {'samples': 0, 'seconds': 0, 'error': None, 'root': root}
    listener = lldb.SBListener('wincode')
    error = lldb.SBError()
    process = debugger.CreateTarget('').AttachToProcessWithID(listener, pid, error)
    if error.Fail():
        result['error'] = error.GetCString()
    else:
        settle(process, lldb.eStateStopped)
        start = time.time()
        try:
            sample(process, listener, start + seconds, result, stop)
        finally:
            result['seconds'] = time.time() - start
            if process.GetState() not in ENDED:
                process.Detach()
    with open(out + '.part', 'w', encoding='utf-8') as f:
        json.dump(result, f, default=list)
    os.replace(out + '.part', out)


def sample(process, listener, end, result, stop):
    cache = {}
    while time.time() < end and not os.path.exists(stop):
        if process.Continue().Fail() or wait(listener, lldb.eStateRunning, 2) != lldb.eStateRunning:
            return
        time.sleep(0.005)
        if process.GetState() in ENDED:
            return
        process.Stop()
        if wait(listener, lldb.eStateStopped) != lldb.eStateStopped:
            return
        result['samples'] += 1
        for thread in process:
            frames = [describe(f, cache) for f in thread.frames[:200]]
            # Skip sleeping threads and the one Windows adds to interrupt the program.
            if not frames or frames[0]['name'].startswith(WAITING) or any(f['name'] == 'DbgUiRemoteBreakin' for f in frames[:4]):
                continue
            node = result['root']
            stack = frames[::-1]
            for f, callee in zip(stack, stack[1:] + [None]):
                # Swift's specialized copy of a function is called by the original, which has no source. Show only the copy.
                if callee and f['name'] == callee['name'] and f['copy'] != callee['copy']:
                    continue
                node = node['children'].setdefault(f['key'], {'name': f['name'], 'file': f['file'], 'line': f['line'], 'weight': 0, 'children': {}})
            node['weight'] += 1


def describe(frame, cache):
    pc = frame.GetPC()
    # Inlined functions share an address, so the name is part of the key.
    key = (pc, frame.GetFunctionName())
    if key not in cache:
        function = frame.GetBlock().GetContainingInlinedBlock() if frame.IsInlined() else None
        entry = frame.GetLineEntry()
        spec = entry.GetFileSpec()
        name = (frame.GetDisplayFunctionName() or hex(pc)).replace('specialized ', '')
        declared = frame.GetFunction().GetStartAddress().GetLineEntry().GetLine() if frame.GetFunction().IsValid() and not function else entry.GetLine()
        file = os.path.join(spec.GetDirectory() or '', spec.GetFilename() or '') if spec.IsValid() and spec.GetFilename() else None
        cache[key] = {'copy': 'specialized ' in (frame.GetDisplayFunctionName() or ''), 'key': name + '|' + (file or ''), 'name': name, 'file': file, 'line': declared if file and 0 < declared < 10000000 else None}
    return cache[key]
