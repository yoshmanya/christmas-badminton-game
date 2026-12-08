"""Check only containers attached to this job's private Docker network."""
import json
import subprocess

network = json.loads(subprocess.check_output(["docker", "network", "inspect", "plate-local"]))[0]
containers = list(network["Containers"])
assert containers, "No local Supabase containers"
for item in json.loads(subprocess.check_output(["docker", "inspect", *containers])):
    for bindings in item["NetworkSettings"]["Ports"].values():
        assert all(b["HostIp"] in ("127.0.0.1", "::1") for b in bindings or []), "Non-loopback binding"
print("PASS loopback port bindings")
