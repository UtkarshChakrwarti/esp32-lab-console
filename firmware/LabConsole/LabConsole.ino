// ESP32-C3 Lab Console. Arduino-ESP32 4.0.0, USB CDC enabled.
// Passive discovery and explicit, same-subnet TCP connection checks.
#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <Preferences.h>
#include <BLE.h>
#include <esp_system.h>

const IPAddress AP_IP(192,168,4,1), AP_MASK(255,255,255,0);
const char *UI_ORIGIN = "https://utkarshchakrwarti.github.io";
WebServer server(80);
Preferences prefs;
String apName, apPassword, token, serialLine;
String wifiResults="[]", bleResults="[]", portResults="[]", jobError;
String hostAddress;
uint16_t ports[16];
int portCount=0, portIndex=0;
int job=0; // 0 idle, 1 Wi-Fi, 2 BLE, 3 TCP
unsigned long jobStarted=0, lastJob=0, rebootAt=0;

String quote(const String &s) {
  String out="\""; out.reserve(s.length()+8);
  const char hex[]="0123456789abcdef";
  for (unsigned int i=0;i<s.length();i++) {
    uint8_t c=s[i];
    if(c=='"'||c=='\\'){out+='\\';out+=(char)c;}
    else if(c<32){out+="\\u00";out+=hex[c>>4];out+=hex[c&15];}
    else out+=(char)c;
  }
  return out+'"';
}
String randomHex(int bytes) {
  String s; const char hex[]="0123456789abcdef";
  for(int i=0;i<bytes;i++){uint8_t n=esp_random();s+=hex[n>>4];s+=hex[n&15];}
  return s;
}
bool originAllowed(const String &origin) {
  return origin.isEmpty()||origin==UI_ORIGIN||origin=="http://127.0.0.1:8765"||origin=="http://localhost:8765";
}
void sendJson(int code,const String &body) {
  String origin=server.header("Origin");
  if(!origin.isEmpty()&&originAllowed(origin)){
    server.sendHeader("Access-Control-Allow-Origin",origin);
    server.sendHeader("Vary","Origin");
    server.sendHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");
    server.sendHeader("Access-Control-Allow-Headers","Content-Type, X-Device-Token");
  }
  server.sendHeader("Cache-Control","no-store");
  server.sendHeader("X-Content-Type-Options","nosniff");
  server.send(code,"application/json",body);
}
bool authorized() {
  if(!originAllowed(server.header("Origin"))){sendJson(403,"{\"error\":\"Origin not allowed\"}");return false;}
  String supplied=server.header("X-Device-Token");
  uint8_t diff=supplied.length()!=token.length();
  for(unsigned int i=0;i<token.length();i++)diff|=token[i]^(i<supplied.length()?supplied[i]:0);
  if(diff){sendJson(401,"{\"error\":\"Enter the device token shown over USB\"}");return false;}
  return true;
}
String statusJson() {
  return "{\"name\":"+quote(apName)+",\"version\":\"0.1.0\",\"chip\":"+quote(ESP.getChipModel())+
    ",\"apIP\":"+quote(WiFi.softAPIP().toString())+",\"clients\":"+WiFi.softAPgetStationNum()+
    ",\"uptime\":"+(millis()/1000)+",\"heap\":"+ESP.getFreeHeap()+",\"flash\":"+ESP.getFlashChipSize()+
    ",\"stationConnected\":"+(WiFi.status()==WL_CONNECTED?"true":"false")+
    ",\"stationIP\":"+quote(WiFi.localIP().toString())+",\"stationSSID\":"+quote(WiFi.SSID())+
    ",\"job\":"+job+",\"jobStarted\":"+jobStarted+",\"lastJob\":"+lastJob+",\"error\":"+quote(jobError)+"}";
}
String resultsJson() {
  return "{\"job\":"+String(job)+",\"error\":"+quote(jobError)+",\"wifi\":"+wifiResults+
    ",\"ble\":"+bleResults+",\"host\":"+quote(hostAddress)+",\"ports\":"+portResults+"}";
}
String authName(wifi_auth_mode_t a) {
  switch(a){
    case WIFI_AUTH_OPEN:return "Open";
    case WIFI_AUTH_WEP:return "WEP";
    case WIFI_AUTH_WPA_PSK:return "WPA";
    case WIFI_AUTH_WPA2_PSK:return "WPA2";
    case WIFI_AUTH_WPA_WPA2_PSK:return "WPA/WPA2";
    case WIFI_AUTH_WPA2_ENTERPRISE:return "WPA2 Enterprise";
    case WIFI_AUTH_WPA3_PSK:return "WPA3";
    case WIFI_AUTH_WPA2_WPA3_PSK:return "WPA2/WPA3";
    default:return "Other";
  }
}
void finishJob() {job=0;lastJob=millis();}
bool beginJob(int kind) {
  if(job){jobError="Another check is running";return false;}
  jobError="";jobStarted=millis();job=kind;return true;
}
bool startWifi() {
  if(!beginJob(1))return false;
  WiFi.scanDelete();
  int n=WiFi.scanNetworks(true,true,true,120);
  if(n==WIFI_SCAN_FAILED){jobError="Wi-Fi scan could not start";finishJob();return false;}
  return true;
}
bool startBle() {
  if(!beginJob(2))return false;
  if(!BLE.isInitialized()){
    BTStatus init=BLE.begin("ESP32 Lab Console");
    if(!init){jobError=String("BLE initialization failed: ")+init.toString();finishJob();return false;}
  }
  BLEScan scan=BLE.getScan();
  scan.setActiveScan(false);scan.setFilterDuplicates(true);
  scan.setInterval(160);scan.setWindow(80);scan.clearResults();
  BTStatus started=scan.start(3000);
  if(!started){jobError=String("BLE scan failed: ")+started.toString();finishJob();return false;}
  return true;
}
bool hostAllowed(IPAddress ip) {
  IPAddress local, mask;
  if(WiFi.status()==WL_CONNECTED){local=WiFi.localIP();mask=WiFi.subnetMask();}
  else {local=AP_IP;mask=AP_MASK;}
  if(ip[0]==0||ip[0]==127||ip[0]>=224||ip==local||ip==AP_IP)return false;
  uint32_t h=(uint32_t)ip, l=(uint32_t)local, m=(uint32_t)mask;
  return (h&m)==(l&m)&&(h&~m)!=0&&(h&~m)!=(~m);
}
bool parsePorts(String value) {
  portCount=0;
  while(value.length()){
    int comma=value.indexOf(',');String item=comma<0?value:value.substring(0,comma);item.trim();
    if(item.isEmpty()||item.length()>5||portCount>=16)return false;
    for(unsigned int j=0;j<item.length();j++)if(!isDigit(item[j]))return false;
    long n=item.toInt();if(n<1||n>65535)return false;
    for(int j=0;j<portCount;j++)if(ports[j]==n)return false;
    ports[portCount++]=n;
    if(comma<0)break;
    value=value.substring(comma+1);if(value.isEmpty())return false;
  }
  return portCount>0;
}
bool startHost(const String &host,const String &list) {
  if(job){jobError="Another check is running";return false;}
  IPAddress ip;
  if(!ip.fromString(host)||!hostAllowed(ip)){jobError="Choose another device on the ESP32's connected subnet";return false;}
  if(!parsePorts(list)){jobError="Enter 1 to 16 unique TCP ports, each between 1 and 65535";return false;}
  beginJob(3);hostAddress=host;portIndex=0;portResults="[]";return true;
}
void pollJob() {
  if(job==1){
    int n=WiFi.scanComplete();
    if(n==WIFI_SCAN_RUNNING)return;
    if(n<0){jobError="Wi-Fi scan failed";finishJob();return;}
    wifiResults="[";
    for(int i=0;i<n&&i<48;i++){
      if(i)wifiResults+=',';
      wifiResults+="{\"ssid\":"+quote(WiFi.SSID(i))+",\"bssid\":"+quote(WiFi.BSSIDstr(i))+
        ",\"rssi\":"+WiFi.RSSI(i)+",\"channel\":"+WiFi.channel(i)+",\"security\":"+quote(authName(WiFi.encryptionType(i)))+"}";
    }
    wifiResults+=']';WiFi.scanDelete();finishJob();
  }else if(job==2){
    BLEScan scan=BLE.getScan();if(scan.isScanning())return;
    bleResults="[";auto results=scan.getResults();int i=0;
    for(const BLEAdvertisedDevice &dev:results){
      if(i>=48)break;if(i++)bleResults+=',';
      bleResults+="{\"name\":"+quote(dev.haveName()?dev.getName():String(""))+
        ",\"address\":"+quote(dev.getAddress().toString())+",\"rssi\":"+dev.getRSSI()+
        ",\"service\":"+quote(dev.haveServiceUUID()?dev.getServiceUUID().toString():String(""))+"}";
    }
    bleResults+=']';scan.clearResults();finishJob();
  }else if(job==3){
    IPAddress ip;ip.fromString(hostAddress);
    if(!hostAllowed(ip)){jobError="Network changed; check stopped";finishJob();return;}
    WiFiClient client;uint32_t began=millis();bool ok=client.connect(ip,ports[portIndex],300);client.stop();
    String item="{\"port\":"+String(ports[portIndex])+",\"connected\":"+(ok?"true":"false")+",\"elapsedMs\":"+(millis()-began)+"}";
    if(portIndex==0)portResults="["+item+"]";
    else {portResults.remove(portResults.length()-1);portResults+=","+item+"]";}
    if(++portIndex>=portCount)finishJob();
  }
  if(job&&millis()-jobStarted>20000){jobError="Check timed out";if(job==1)WiFi.scanDelete();if(job==2)BLE.getScan().stop();finishJob();}
}
void printConfig() {
  Serial.println("CONFIG "+String("{\"ssid\":")+quote(apName)+",\"password\":"+quote(apPassword)+
    ",\"token\":"+quote(token)+",\"ip\":\"192.168.4.1\",\"origin\":"+quote(UI_ORIGIN)+"}");
}
void handleSerial() {
  while(Serial.available()){
    char c=Serial.read();if(c=='\r')continue;
    if(c!='\n'){if(serialLine.length()<256)serialLine+=c;else serialLine="";continue;}
    String line=serialLine;serialLine="";line.trim();
    if(line=="INFO")printConfig();
    else if(line=="STATUS")Serial.println("STATUS "+statusJson());
    else if(line=="RESULTS")Serial.println("RESULTS "+resultsJson());
    else if(line=="WIFI")Serial.println(startWifi()?"OK WIFI":"ERROR "+jobError);
    else if(line=="BLE")Serial.println(startBle()?"OK BLE":"ERROR "+jobError);
    else if(!line.isEmpty())Serial.println("Commands: INFO STATUS WIFI BLE RESULTS");
  }
}
void setup() {
  Serial.begin(115200);delay(1200);
  prefs.begin("labconsole",false);
  token=prefs.getString("token","");apPassword=prefs.getString("apPass","");
  if(token.isEmpty()){token=randomHex(24);prefs.putString("token",token);}
  if(apPassword.isEmpty()){apPassword=randomHex(8);prefs.putString("apPass",apPassword);}
  prefs.end();
  apName="ESP32-Lab-"+String((uint32_t)ESP.getEfuseMac()&0xffff,HEX);
  WiFi.persistent(false);WiFi.mode(WIFI_AP_STA);WiFi.setAutoReconnect(false);
  if(!WiFi.softAPConfig(AP_IP,AP_IP,AP_MASK)||!WiFi.softAP(apName.c_str(),apPassword.c_str())){
    Serial.println("FATAL: AP setup failed");return;
  }
  const char *headers[]={"Origin","X-Device-Token"};server.collectHeaders(headers,2);
  server.on("/api/status",HTTP_GET,[]{if(authorized())sendJson(200,statusJson());});
  server.on("/api/results",HTTP_GET,[]{if(authorized())sendJson(200,resultsJson());});
  server.on("/api/wifi/scan",HTTP_POST,[]{if(!authorized())return;bool ok=startWifi();sendJson(ok?202:409,ok?"{\"started\":true}":"{\"error\":"+quote(jobError)+"}");});
  server.on("/api/ble/scan",HTTP_POST,[]{if(!authorized())return;bool ok=startBle();sendJson(ok?202:409,ok?"{\"started\":true}":"{\"error\":"+quote(jobError)+"}");});
  server.on("/api/host/check",HTTP_POST,[]{if(!authorized())return;bool ok=startHost(server.arg("host"),server.arg("ports"));sendJson(ok?202:400,ok?"{\"started\":true}":"{\"error\":"+quote(jobError)+"}");});
  server.on("/api/network/join",HTTP_POST,[]{
    if(!authorized())return;if(job){sendJson(409,"{\"error\":\"Wait for the running check\"}");return;}
    String ssid=server.arg("ssid"),pass=server.arg("password");
    if(ssid.isEmpty()||ssid.length()>32||pass.length()>63){sendJson(400,"{\"error\":\"Invalid Wi-Fi settings\"}");return;}
    WiFi.begin(ssid.c_str(),pass.c_str());sendJson(202,"{\"joining\":true}");
  });
  server.on("/api/network/leave",HTTP_POST,[]{if(authorized()){if(job){sendJson(409,"{\"error\":\"Wait for the running check\"}");return;}WiFi.disconnect(false,true);sendJson(200,"{\"disconnected\":true}");}});
  server.on("/",HTTP_GET,[]{server.send(200,"text/plain","ESP32 Lab Console API. Dashboard: https://utkarshchakrwarti.github.io/esp32-lab-console/ . USB command INFO shows connection details.");});
  server.onNotFound([]{
    if(server.method()==HTTP_OPTIONS){if(originAllowed(server.header("Origin")))sendJson(204,"");else sendJson(403,"{\"error\":\"Origin not allowed\"}");}
    else sendJson(404,"{\"error\":\"Not found\"}");
  });
  server.begin();Serial.println("ESP32 Lab Console ready at 192.168.4.1");printConfig();
}
void loop(){server.handleClient();handleSerial();pollJob();delay(2);}
