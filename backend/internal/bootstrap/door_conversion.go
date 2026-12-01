package bootstrap

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"gorm.io/gorm"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

const doorConversionUID = "esp32-55f7e6c7d3e01d97"

func EnsureDoorAccessDevice(ctx context.Context, db *gorm.DB, log *slog.Logger) error {
	var device models.DeviceRegistration
	err := db.WithContext(ctx).Where("device_uid = ?", doorConversionUID).First(&device).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return fmt.Errorf("lookup door access device: %w", err)
	}

	var reader models.DeviceReader
	readerErr := db.WithContext(ctx).
		Where("device_registration_id = ? AND reader_key = ?", device.ID, "door").
		First(&reader).Error
	if readerErr != nil && !errors.Is(readerErr, gorm.ErrRecordNotFound) {
		return fmt.Errorf("lookup door reader: %w", readerErr)
	}

	var legacyReaderCount int64
	if err := db.WithContext(ctx).Model(&models.DeviceReader{}).
		Where("device_registration_id = ? AND reader_key <> ?", device.ID, "door").
		Count(&legacyReaderCount).Error; err != nil {
		return fmt.Errorf("count legacy door readers: %w", err)
	}

	deviceConverted := device.DeviceType == "door_access" && device.Name == "Door Access"
	readerConverted := readerErr == nil && reader.Label == "Door reader"
	if deviceConverted && readerConverted && legacyReaderCount == 0 {
		return nil
	}

	log.Info("converting device to door access", "uid", doorConversionUID, "old_type", device.DeviceType, "old_name", device.Name)
	err = db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if !deviceConverted {
			if err := tx.Model(&device).Updates(map[string]any{
				"device_type": "door_access",
				"name":        "Door Access",
			}).Error; err != nil {
				return fmt.Errorf("update door access device: %w", err)
			}
		}

		if readerErr == nil {
			if reader.Label != "Door reader" {
				if err := tx.Model(&reader).Update("label", "Door reader").Error; err != nil {
					return fmt.Errorf("update door reader label: %w", err)
				}
			}
		} else {
			var legacy models.DeviceReader
			legacyErr := tx.Where("device_registration_id = ? AND reader_key IN ?", device.ID, []string{"login", "logout", "attendance"}).
				Order("id ASC").First(&legacy).Error
			switch {
			case legacyErr == nil:
				if err := tx.Model(&legacy).Updates(map[string]any{
					"reader_key": "door",
					"label":      "Door reader",
				}).Error; err != nil {
					return fmt.Errorf("convert door reader: %w", err)
				}
			case errors.Is(legacyErr, gorm.ErrRecordNotFound):
				if err := tx.Create(&models.DeviceReader{
					DeviceRegistrationID: device.ID,
					ReaderKey:            "door",
					Label:                "Door reader",
					Readiness:            "not_ready",
				}).Error; err != nil {
					return fmt.Errorf("create door reader: %w", err)
				}
			default:
				return fmt.Errorf("lookup legacy door reader: %w", legacyErr)
			}
		}

		if err := tx.Where("device_registration_id = ? AND reader_key <> ?", device.ID, "door").
			Delete(&models.DeviceReader{}).Error; err != nil {
			return fmt.Errorf("remove legacy door readers: %w", err)
		}
		return nil
	})
	if err != nil {
		return err
	}

	log.Info("door access device converted successfully", "uid", doorConversionUID, "new_type", "door_access")
	return nil
}
