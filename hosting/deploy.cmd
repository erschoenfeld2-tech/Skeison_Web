@echo off
rem Skeison Web: deploy.sh aus PowerShell oder cmd aufrufen, z. B. "C:\srv\skeison\bin\deploy.cmd status"
rem Braucht eine Sitzung mit Administratorrechten (SSH als hm_2 hat sie immer).
"C:\Program Files\Git\bin\bash.exe" "%~dp0deploy.sh" %*
