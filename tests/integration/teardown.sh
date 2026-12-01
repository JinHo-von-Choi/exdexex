#!/bin/bash
# Stops the SSH servers started by setup.sh
docker rm -f exdexex-it-bastion exdexex-it-target >/dev/null 2>&1
docker network rm exdexex-it-inner >/dev/null 2>&1
exit 0
