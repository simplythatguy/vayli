import subprocess, sys, os, json
# frames.py <video> <outdir> : dumps native frames (small) with timestamps
v, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
for f in os.listdir(out): os.remove(os.path.join(out, f))
subprocess.run(['ffmpeg','-v','quiet','-i',v,'-fps_mode','passthrough','-vf','scale=195:-1',os.path.join(out,'%06d.png')],check=True)
pts = subprocess.run(['ffprobe','-v','quiet','-select_streams','v','-show_entries','frame=pts_time','-of','csv=p=0',v],capture_output=True,text=True).stdout.split()
files = sorted(os.listdir(out))
json.dump([[f, float(t.strip(','))] for f,t in zip(files,pts)], open(os.path.join(out,'index.json'),'w'))
print(len(files), len(pts))
