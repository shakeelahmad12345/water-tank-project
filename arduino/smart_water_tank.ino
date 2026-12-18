#include <LiquidCrystal.h>

const int trigPin = 9;
const int echoPin = 10;
// Provisional glass configuration - verify these dimensions experimentally.
const int tankHeightCm = 15;
const int capacityMilliliters = 825;
const float sensorOffsetCm = 0.0;
const float minValidDistanceCm = 4.5;
const float maxValidDistanceCm = 15.0;

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);

unsigned long lastReadingMs = 0;

float medianDistanceCm() {
  float samples[5];
  for (int i = 0; i < 5; i++) {
    digitalWrite(trigPin, LOW);
    delayMicroseconds(2);
    digitalWrite(trigPin, HIGH);
    delayMicroseconds(10);
    digitalWrite(trigPin, LOW);

    unsigned long duration = pulseIn(echoPin, HIGH, 30000UL);
    if (duration == 0) {
      samples[i] = -1.0;
    } else {
      samples[i] = duration * 0.0343 / 2.0;
    }
    delay(30);
  }

  for (int i = 0; i < 5; i++) {
    for (int j = i + 1; j < 5; j++) {
      if (samples[j] >= 0.0 && (samples[i] < 0.0 || samples[j] < samples[i])) {
        float temporary = samples[i];
        samples[i] = samples[j];
        samples[j] = temporary;
      }
    }
  }

  return samples[2];
}

void setup() {
  Serial.begin(9600);
  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
  lcd.begin(16, 2);
  lcd.print("Smart Aqua");
  lcd.setCursor(0, 1);
  lcd.print("Initializing...");
  delay(1200);
  lcd.clear();
}

void loop() {
  if (millis() - lastReadingMs < 1000) return;
  lastReadingMs = millis();

  float distanceCm = medianDistanceCm();
  if (distanceCm < minValidDistanceCm || distanceCm > maxValidDistanceCm) {
    lcd.clear();
    lcd.print("Sensor: INVALID");
    lcd.setCursor(0, 1);
    lcd.print("Check distance");
    Serial.println("{\"error\":\"invalid_distance\",\"distance_cm\":-1}");
    return;
  }

  float waterLevelCm = maxValidDistanceCm - (distanceCm - sensorOffsetCm);
  waterLevelCm = constrain(waterLevelCm, 0.0, (float)tankHeightCm);
  float waterPercentage = (maxValidDistanceCm - distanceCm) /
                          (maxValidDistanceCm - minValidDistanceCm) * 100.0;
  waterPercentage = constrain(waterPercentage, 0.0, 100.0);
  float remainingMilliliters = capacityMilliliters * (1.0 - waterPercentage / 100.0);

  Serial.print("{\"distance_cm\":");
  Serial.print(distanceCm, 1);
  Serial.print(",\"water_level_cm\":");
  Serial.print(waterLevelCm, 1);
  Serial.print(",\"water_percentage\":");
  Serial.print(waterPercentage, 1);
  Serial.print(",\"remaining_ml\":");
  Serial.print(remainingMilliliters, 1);
  Serial.print(",\"timestamp\":");
  Serial.print(millis() / 1000);
  Serial.println("}");

  lcd.clear();
  lcd.print("Level ");
  lcd.print(waterPercentage, 1);
  lcd.print("%");
  lcd.setCursor(0, 1);
  lcd.print(waterLevelCm, 1);
  lcd.print("cm Dist ");
  lcd.print(distanceCm, 1);
  lcd.print("cm");
}
