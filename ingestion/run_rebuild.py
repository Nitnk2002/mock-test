import datetime, subprocess, sys

start_time = datetime.datetime.now()
print(f"==========================================================")
print(f"BUILD START TIME: {start_time.isoformat()}")
print(f"==========================================================")

cmd = [sys.executable, "ingestion/build.py", "--all"]
proc = subprocess.run(cmd)

end_time = datetime.datetime.now()
duration = (end_time - start_time).total_seconds()
print(f"==========================================================")
print(f"BUILD END TIME  : {end_time.isoformat()}")
print(f"BUILD DURATION  : {duration:.2f} seconds")
print(f"EXIT CODE       : {proc.returncode}")
print(f"==========================================================")

sys.exit(proc.returncode)
