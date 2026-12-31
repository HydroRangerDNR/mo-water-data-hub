MISSOURI WATER DATA HUB - OFFLINE COPY
MoDNR Water Resources Center public-data pilot (DRAFT)
======================================================================

DRAFT. This site is a draft built from public data. It is not to be
used for any purpose yet.

WHAT THIS IS
A copy of the Missouri Water Data Hub website (lakes, streamflow,
groundwater, drought and the site survey, with the background map)
that runs on your own computer, with no internet connection needed.
It uses public data only. Every plate is in it except Plate 8,
Drawdown (see NEEDS AN INTERNET CONNECTION below).

Data in this copy: as of {{DATA_DATE}}
This copy was made: {{PACKAGED_DATE}}

The data stay as of that date. They are refreshed only when you
download a new copy (a new copy is published every night), or when you
use the website itself, or the website installed as an app, online.


HOW TO START IT
First unzip (extract) the whole download. On Windows: right-click the
zip file, choose "Extract All...", then open the extracted folder.
(Starting it from inside the zip file without extracting will not work.)

Windows:
  Double-click "Start Water Data Hub.bat".
  A small black window opens, then the hub opens in your web browser.
  - It uses Python if Python is installed. If not, it uses Windows
    PowerShell, which is part of Windows. Nothing is installed.
  - If Windows shows "Windows protected your PC", choose "More info",
    then "Run anyway". (Or, before extracting: right-click the zip file,
    choose Properties, tick "Unblock", then OK.)

Mac or Linux (needs Python 3):
  Open a Terminal in the extracted folder and type:   sh start.sh

If the browser does not open by itself, copy the address shown in the
window (it starts with http://127.0.0.1: or http://localhost:) into
your web browser.


HOW TO STOP IT
Close the small window (or press Ctrl+C in it). The hub stops working
in the browser until you start it again.


NEEDS AN INTERNET CONNECTION
Plate 8, Drawdown, and section 7.4 of the Site survey (drawdown) need
an internet connection. The drawdown tool and its data are not in this
copy. Here, opening Plate 8 shows a short page that says so, and
section 7.4 reads "Drawdown needs an internet connection; not
available offline." Every other part of the site survey works here.
To use them, open the Water Data Hub website with an internet
connection.

The drawdown tool is a draft:
DRAFT. This drawdown tool is still being built and checked. Its
results are not to be used for any purpose yet.


GOOD TO KNOW
- It runs only on this computer. The small web server it starts can be
  reached only from this computer (address 127.0.0.1 or localhost),
  hands out only the hub's own files, and sends nothing anywhere.
- The line at the top right of the hub reads "Offline: data as of" and
  the date of the data in this copy.
- The Site survey works offline, except its drawdown section (7.4).
  Its river trace and current flows come from live USGS and NOAA
  services: with an internet connection they work as usual; without
  one they read "not available".
- To remove the copy, delete the extracted folder.


WHAT IS IN THIS FOLDER
  Start Water Data Hub.bat   starts it on Windows
  start.sh                   starts it on a Mac or Linux
  README-OFFLINE.txt         this file
  server\                    the small web server (Python and PowerShell
                             versions; plain text, readable in Notepad)
  site\                      the hub's website files, data and map
