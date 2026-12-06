#include <iostream>
#include <vector>

using namespace std;

void printVector(const vector<int>& values) {
    for (int value : values) {
        cout << value << " ";
    }
    cout << "\n";
}

int partition(vector<int>& values, int low, int high) {
    int pivot = values[high];
    int smallerIndex = low - 1;

    for (int current = low; current < high; ++current) {
        if (values[current] <= pivot) {
            ++smallerIndex;
            swap(values[smallerIndex], values[current]);
        }
    }

    swap(values[smallerIndex + 1], values[high]);
    return smallerIndex + 1;
}

void quickSort(vector<int>& values, int low, int high) {
    if (low >= high) {
        return;
    }

    int pivotIndex = partition(values, low, high);
    quickSort(values, low, pivotIndex - 1);
    quickSort(values, pivotIndex + 1, high);
}

void merge(vector<int>& values, int left, int middle, int right) {
    vector<int> leftPart(
        values.begin() + left,
        values.begin() + middle + 1
    );
    vector<int> rightPart(
        values.begin() + middle + 1,
        values.begin() + right + 1
    );

    int leftIndex = 0;
    int rightIndex = 0;
    int destination = left;

    while (
        leftIndex < static_cast<int>(leftPart.size()) &&
        rightIndex < static_cast<int>(rightPart.size())
    ) {
        if (leftPart[leftIndex] <= rightPart[rightIndex]) {
            values[destination++] = leftPart[leftIndex++];
        } else {
            values[destination++] = rightPart[rightIndex++];
        }
    }

    while (leftIndex < static_cast<int>(leftPart.size())) {
        values[destination++] = leftPart[leftIndex++];
    }

    while (rightIndex < static_cast<int>(rightPart.size())) {
        values[destination++] = rightPart[rightIndex++];
    }
}

void mergeSort(vector<int>& values, int left, int right) {
    if (left >= right) {
        return;
    }

    int middle = left + (right - left) / 2;
    mergeSort(values, left, middle);
    mergeSort(values, middle + 1, right);
    merge(values, left, middle, right);
}

int main() {
    vector<int> original = {56, 76, 43, 6, 234, 87, 34};
    vector<int> quickValues = original;
    vector<int> mergeValues = original;

    quickSort(
        quickValues,
        0,
        static_cast<int>(quickValues.size()) - 1
    );
    mergeSort(
        mergeValues,
        0,
        static_cast<int>(mergeValues.size()) - 1
    );

    cout << "Original data:  ";
    printVector(original);
    cout << "Quicksort:      ";
    printVector(quickValues);
    cout << "Merge sort:     ";
    printVector(mergeValues);

    return 0;
}
