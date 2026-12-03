"""Repack the pinned core sources without GUI artwork, ROMs, demos or binary tools."""
from pathlib import Path
import hashlib, sys, tarfile
root=Path(__file__).resolve().parents[1]
source=Path(sys.argv[1])
with source.open('rb') as f:
    if hashlib.file_digest(f,'sha256').hexdigest()!='bef905c648db1f669b77f7e839af5cef4d8e1cc691c2866daa619611a281402b':raise ValueError('Wrong upstream archive')
exclude={'.png','.psd','.ico','.exe','.pdf','.ttf','.zip','.mid','.syx','.bin','.rom','.fxb','.au','.wav'}
with tarfile.open(source,'r|xz') as src,tarfile.open(root/'vendor'/'gearmulator-2.2.2-ucor-source.tar.xz','w:xz',preset=3) as out:
    for member in src:
        rel=Path(*Path(member.name).parts[1:]);
        if not member.isfile() or not rel.parts or rel.parts[0]!='gearmulator' or rel.suffix.lower() in exclude:continue
        file=src.extractfile(member); member.name=rel.as_posix(); member.uid=member.gid=0; member.uname=member.gname='';member.mtime=0
        out.addfile(member,file)
